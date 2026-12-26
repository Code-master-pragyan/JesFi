'use strict';

/**
 * PHASE 2A.1 ISOLATED TEST-ONLY SEARCH HARNESS
 *
 * Guarantees:
 * - Zero production database connections (patches mongoose.connect / createConnection to fail loudly).
 * - Blocks unexpected outbound HTTP/HTTPS/fetch network requests.
 * - Does not start production server.js or Socket.IO.
 * - Supports explicit positive & negative operator checks ($and, $or, $in, $nin, $ne, $gt, $gte, $lt, $lte, $regex, nested & array paths, ObjectId comparison).
 * - Explicitly throws on unsupported MongoDB operators instead of returning misleading results.
 * - Captures lightweight DB operation telemetry for performance diagnostics.
 */

const { PassThrough } = require('stream');
const http = require('http');
const https = require('https');
const express = require('express');
const mongoose = require('mongoose');
const Module = require('module');
const jwt = require('jsonwebtoken');

const SUPPORTED_QUERY_OPS = new Set(['$regex', '$options', '$in', '$nin', '$ne', '$gt', '$gte', '$lt', '$lte', '$elemMatch', '$exists', '$size']);

function cloneDeep(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (val instanceof Date) return new Date(val.getTime());
  if (val instanceof mongoose.Types.ObjectId) return new mongoose.Types.ObjectId(val.toString());
  if (Array.isArray(val)) return val.map(cloneDeep);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = cloneDeep(v);
  }
  return out;
}

function normalizeComparable(v) {
  if (v === null || v === undefined) return v;
  if (v instanceof mongoose.Types.ObjectId || (v && v._bsontype === 'ObjectId')) {
    return v.toString();
  }
  if (typeof v === 'object' && v._id !== undefined && !Array.isArray(v) && !(v instanceof Date)) {
    return normalizeComparable(v._id);
  }
  return v;
}

function getValuesAtPath(obj, parts, preserveLeafArray = false) {
  if (parts.length === 0) return [obj];
  if (!obj || typeof obj !== 'object') return [undefined];
  const [head, ...rest] = parts;

  if (Array.isArray(obj)) {
    if (/^\d+$/.test(head)) {
      const idx = Number(head);
      if (idx < 0 || idx >= obj.length) return [undefined];
      return getValuesAtPath(obj[idx], rest, preserveLeafArray);
    }
    const collected = [];
    for (const item of obj) {
      collected.push(...getValuesAtPath(item, parts, preserveLeafArray));
    }
    return collected;
  }

  if (!(head in obj)) return [undefined];
  const val = obj[head];
  if (rest.length === 0) {
    if (Array.isArray(val) && !preserveLeafArray) return val;
    return [val];
  }
  return getValuesAtPath(val, rest, preserveLeafArray);
}

function setDottedPath(target, dottedKey, value) {
  const parts = String(dottedKey).split('.');
  let cur = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const k = parts[i];
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
    if (!cur[k] || typeof cur[k] !== 'object') {
      cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    }
    cur = cur[k];
  }
  const leaf = parts[parts.length - 1];
  if (leaf === '__proto__' || leaf === 'constructor' || leaf === 'prototype') return;
  cur[leaf] = cloneDeep(value);
}

function unsetDottedPath(target, dottedKey) {
  const parts = String(dottedKey).split('.');
  let cur = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const k = parts[i];
    if (!cur || typeof cur !== 'object' || !(k in cur)) return;
    cur = cur[k];
  }
  if (cur && typeof cur === 'object') {
    delete cur[parts[parts.length - 1]];
  }
}

function applyMongoUpdate(doc, update = {}) {
  const next = cloneDeep(doc);
  const hasOperatorKeys = Object.keys(update).some((k) => k.startsWith('$'));
  if (!hasOperatorKeys) {
    for (const [k, v] of Object.entries(update)) {
      setDottedPath(next, k, v);
    }
  } else {
    if (update.$set && typeof update.$set === 'object') {
      for (const [k, v] of Object.entries(update.$set)) {
        setDottedPath(next, k, v);
      }
    }
    if (update.$unset && typeof update.$unset === 'object') {
      for (const k of Object.keys(update.$unset)) {
        unsetDottedPath(next, k);
      }
    }
  }
  next._id = doc._id;
  if (typeof doc.save === 'function') next.save = doc.save;
  if (typeof doc.populate === 'function') next.populate = doc.populate;
  return next;
}

function compileRegex(cond) {
  if (cond instanceof RegExp) return cond;
  if (cond && typeof cond === 'object' && '$regex' in cond) {
    if (cond.$regex instanceof RegExp) return cond.$regex;
    return new RegExp(String(cond.$regex), cond.$options ? String(cond.$options) : '');
  }
  return null;
}

function matchConditionAgainstSingleValue(rawVal, cond) {
  const val = normalizeComparable(rawVal);

  if (cond instanceof RegExp) {
    if (val === undefined || val === null) return false;
    return cond.test(String(val));
  }

  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
    const keys = Object.keys(cond);
    const hasOperator = keys.some((k) => k.startsWith('$'));
    if (hasOperator) {
      for (const op of keys) {
        if (!SUPPORTED_QUERY_OPS.has(op)) {
          throw new Error(`[MockHarness] Unsupported MongoDB query operator '${op}'.`);
        }
      }

      if ('$regex' in cond) {
        const rx = compileRegex(cond);
        if (val === undefined || val === null || !rx.test(String(val))) return false;
      } else if ('$options' in cond) {
        throw new Error('[MockHarness] $options cannot be used without $regex.');
      }

      if ('$in' in cond) {
        if (!Array.isArray(cond.$in)) throw new Error('[MockHarness] $in requires an array.');
        const targets = cond.$in.map(normalizeComparable);
        const matched = targets.some((t) => {
          if (t instanceof RegExp) return val != null && t.test(String(val));
          if (t === null || t === undefined) return val === null || val === undefined;
          return String(t) === String(val);
        });
        if (!matched) return false;
      }

      if ('$nin' in cond) {
        if (!Array.isArray(cond.$nin)) throw new Error('[MockHarness] $nin requires an array.');
        const targets = cond.$nin.map(normalizeComparable);
        const matched = targets.some((t) => {
          if (t instanceof RegExp) return val != null && t.test(String(val));
          if (t === null || t === undefined) return val === null || val === undefined;
          return String(t) === String(val);
        });
        if (matched) return false;
      }

      if ('$exists' in cond) {
        const doesExist = rawVal !== undefined;
        if (Boolean(cond.$exists) !== doesExist) return false;
      }

      if ('$size' in cond) {
        if (!Array.isArray(rawVal) || rawVal.length !== Number(cond.$size)) return false;
      }

      if ('$ne' in cond) {
        const target = normalizeComparable(cond.$ne);
        if (val === target || (val !== undefined && target !== undefined && String(val) === String(target))) {
          return false;
        }
      }

      if ('$gt' in cond) {
        if (val === undefined || val === null || !(Number(val) > Number(cond.$gt))) return false;
      }
      if ('$gte' in cond) {
        if (val === undefined || val === null || !(Number(val) >= Number(cond.$gte))) return false;
      }
      if ('$lt' in cond) {
        if (val === undefined || val === null || !(Number(val) < Number(cond.$lt))) return false;
      }
      if ('$lte' in cond) {
        if (val === undefined || val === null || !(Number(val) <= Number(cond.$lte))) return false;
      }
      if ('$elemMatch' in cond) {
        if (!rawVal || typeof rawVal !== 'object') return false;
        return matchMongoFilter(rawVal, cond.$elemMatch);
      }

      return true;
    }
  }

  const target = normalizeComparable(cond);
  if (val === target) return true;
  if (val !== undefined && val !== null && target !== undefined && target !== null) {
    return String(val) === String(target);
  }
  return false;
}

function matchMongoFilter(doc, filter) {
  if (!filter || Object.keys(filter).length === 0) return true;

  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and') {
      if (!Array.isArray(cond)) throw new Error('[MockHarness] $and requires an array.');
      if (!cond.every((sub) => matchMongoFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$or') {
      if (!Array.isArray(cond)) throw new Error('[MockHarness] $or requires an array.');
      if (!cond.some((sub) => matchMongoFilter(doc, sub))) return false;
      continue;
    }
    if (key.startsWith('$')) {
      throw new Error(`[MockHarness] Unsupported top-level MongoDB logical operator '${key}'.`);
    }

    const parts = key.split('.');
    const preserveLeafArray = Boolean(
      cond && typeof cond === 'object' && !(cond instanceof RegExp) && !(cond instanceof Date) && ('$size' in cond || '$exists' in cond)
    );
    const candidateVals = getValuesAtPath(doc, parts, preserveLeafArray);
    const anyMatched = candidateVals.some((v) => matchConditionAgainstSingleValue(v, cond));
    if (!anyMatched) return false;
  }

  return true;
}

function assignNestedProjection(target, source, pathParts) {
  if (!source || typeof source !== 'object' || pathParts.length === 0) return;
  const [head, ...rest] = pathParts;
  if (!(head in source)) return;

  if (rest.length === 0) {
    target[head] = cloneDeep(source[head]);
    return;
  }

  const srcVal = source[head];
  if (Array.isArray(srcVal)) {
    if (!Array.isArray(target[head])) {
      target[head] = srcVal.map(() => ({}));
    }
    for (let i = 0; i < srcVal.length; i += 1) {
      if (srcVal[i] && typeof srcVal[i] === 'object') {
        if (!target[head][i] || typeof target[head][i] !== 'object') {
          target[head][i] = {};
        }
        assignNestedProjection(target[head][i], srcVal[i], rest);
      }
    }
    return;
  }

  if (srcVal && typeof srcVal === 'object') {
    if (!target[head] || typeof target[head] !== 'object') {
      target[head] = {};
    }
    assignNestedProjection(target[head], srcVal, rest);
  }
}

function applySelectProjection(doc, selectSpec) {
  if (!selectSpec || !doc || typeof doc !== 'object') return doc;
  const tokens = String(selectSpec).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return doc;

  const excludes = tokens.filter((t) => t.startsWith('-')).map((t) => t.slice(1));
  const includes = tokens.filter((t) => !t.startsWith('-'));

  if (includes.length > 0) {
    const out = {};
    if ('_id' in doc && !excludes.includes('_id')) out._id = doc._id;
    for (const field of includes) {
      assignNestedProjection(out, doc, field.split('.'));
    }
    return out;
  }

  const out = cloneDeep(doc);
  for (const ex of excludes) {
    delete out[ex];
  }
  return out;
}

function applyPopulateSpec(doc, popSpec, stores) {
  const { path: fieldPath, select, match, populate: nestedPop } = typeof popSpec === 'string'
    ? { path: popSpec, select: '', match: null, populate: null }
    : popSpec;
  if (!fieldPath || !(fieldPath in doc)) return doc;

  const refMap = {
    shop: stores.shopsById,
    shops: stores.shopsById,
    town: stores.townsById,
    orderId: stores.ordersById,
    product: stores.productsById
  };
  const targetStore = refMap[fieldPath];
  if (!targetStore) return doc;

  const resolveItem = (r) => {
    const key = String(normalizeComparable(r));
    const found = targetStore.get(key);
    if (!found) return r;
    if (match && !matchMongoFilter(found, match)) return null;
    let resolved = cloneDeep(found);
    if (nestedPop) {
      resolved = applyPopulateSpec(resolved, nestedPop, stores);
    }
    return applySelectProjection(resolved, select);
  };

  const out = { ...doc };
  const rawRef = doc[fieldPath];
  if (Array.isArray(rawRef)) {
    out[fieldPath] = rawRef.map(resolveItem).filter((v) => v !== null);
  } else if (rawRef !== null && rawRef !== undefined) {
    out[fieldPath] = resolveItem(rawRef);
  }
  return out;
}

function compareFieldValues(aVal, bVal, dir) {
  if (aVal === bVal) return 0;
  if (aVal === undefined || aVal === null) return 1 * dir;
  if (bVal === undefined || bVal === null) return -1 * dir;
  if (typeof aVal === 'number' && typeof bVal === 'number') {
    return (aVal - bVal) * dir;
  }
  if (aVal instanceof Date || bVal instanceof Date) {
    return (new Date(aVal).getTime() - new Date(bVal).getTime()) * dir;
  }
  return String(aVal).localeCompare(String(bVal)) * dir;
}

function applySortSpec(docs, sortSpec) {
  if (!sortSpec || typeof sortSpec !== 'object') return docs;
  const entries = Object.entries(sortSpec);
  if (entries.length === 0) return docs;
  return [...docs].sort((a, b) => {
    for (const [field, dir] of entries) {
      const d = dir === -1 || dir === 'desc' ? -1 : 1;
      const cmp = compareFieldValues(a?.[field], b?.[field], d);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });
}

function installGlobalIsolationGuards() {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'isolated_offline_test_jwt_secret_key_0001';
  }

  mongoose.connect = async () => {
    throw new Error('[ISOLATION VIOLATION] Unexpected mongoose.connect() called during offline tests.');
  };
  mongoose.createConnection = () => {
    throw new Error('[ISOLATION VIOLATION] Unexpected mongoose.createConnection() called during offline tests.');
  };

  http.request = () => {
    throw new Error('[ISOLATION VIOLATION] Unexpected outbound http.request() blocked.');
  };
  https.request = () => {
    throw new Error('[ISOLATION VIOLATION] Unexpected outbound https.request() blocked.');
  };
  if (typeof global.fetch === 'function') {
    global.fetch = async (url) => {
      throw new Error(`[ISOLATION VIOLATION] Unexpected external fetch(${url}) blocked.`);
    };
  }
}

function createIsolatedSearchContext(catalog) {
  installGlobalIsolationGuards();

  const towns = [...(catalog.towns || [])];
  const shops = [...(catalog.shops || [])];
  const products = [...(catalog.products || [])];
  const users = [...(catalog.users || [])];
  const reviews = [...(catalog.reviews || [])];
  const slips = [...(catalog.slips || [])];
  const orders = [...(catalog.orders || [])];
  const wishlists = [...(catalog.wishlists || [])];

  const townsById = new Map(towns.map((t) => [String(t._id), t]));
  const shopsById = new Map(shops.map((s) => [String(s._id), s]));
  const usersById = new Map(users.map((u) => [String(u._id), u]));
  const ordersById = new Map(orders.map((o) => [String(o._id), o]));
  const productsById = new Map(products.map((p) => [String(p._id), p]));

  const stores = { townsById, shopsById, usersById, ordersById, productsById };

  mongoose.startSession = async () => ({
    async withTransaction(fn) { return fn(); },
    async endSession() {}
  });

  let activeSearchHook = null;

  const telemetry = {
    reset() {
      this.findCalls = 0;
      this.findOneCalls = 0;
      this.countDocumentsCalls = 0;
      this.distinctCalls = 0;
      this.aggregateCalls = 0;
      this.productFindCalls = 0;
      this.productFindLimits = [];
      this.productBatchSizes = [];
      this.productDocsReturned = 0;
      this.hydratedProductDocs = 0;
      this.maxRetainedBatchSize = 0;
      this.unboundedProductFinds = 0;
      this.cursorOpens = 0;
      this.cursorCloses = 0;
      this.activeOpenCursors = 0;
    }
  };
  telemetry.reset();

  function buildQueryChain(collectionName, sourceDocs, filter, single = false) {
    let selectSpec = null;
    const populateSpecs = [];
    let sortSpec = null;
    let skipCount = 0;
    let limitCount = null;
    let batchSizeVal = null;
    let maxTimeMsVal = null;

    const getMatchingSorted = () => {
      const matched = sourceDocs.filter((doc) => matchMongoFilter(doc, filter));
      const sorted = sortSpec ? applySortSpec(matched, sortSpec) : matched;
      let sliced = sorted;
      if (skipCount > 0) sliced = sliced.slice(skipCount);
      if (limitCount !== null) sliced = sliced.slice(0, limitCount);
      return sliced;
    };

    const transformDoc = (raw) => {
      let doc = cloneDeep(raw);
      for (const popSpec of populateSpecs) {
        doc = applyPopulateSpec(doc, popSpec, stores);
      }
      if (selectSpec) {
        doc = applySelectProjection(doc, selectSpec);
      }
      return doc;
    };

    const execute = () => {
      const sliced = getMatchingSorted();

      if (collectionName === 'Product' && !single) {
        telemetry.productFindCalls += 1;
        telemetry.productFindLimits.push(limitCount);
        if (limitCount === null) telemetry.unboundedProductFinds += 1;
        telemetry.productDocsReturned += sliced.length;
        if (filter && filter._id && filter._id.$in) {
          telemetry.hydratedProductDocs += sliced.length;
        }
      }

      const transformed = sliced.map(transformDoc);
      if (single) return transformed[0] || null;
      return transformed;
    };

    const chain = {
      select(spec) { selectSpec = spec; return chain; },
      populate(pathOrObj, select) {
        if (typeof pathOrObj === 'string') {
          populateSpecs.push({ path: pathOrObj, select });
        } else if (pathOrObj && typeof pathOrObj === 'object') {
          populateSpecs.push(pathOrObj);
        }
        return chain;
      },
      sort(spec) { sortSpec = spec; return chain; },
      skip(n) { skipCount = Math.max(0, Number(n) || 0); return chain; },
      limit(n) { limitCount = Math.max(0, Number(n) || 0); return chain; },
      batchSize(n) {
        const parsed = Number(n);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error(`[MockHarness] batchSize() requires a positive finite integer, received: ${n}`);
        }
        batchSizeVal = Math.floor(parsed);
        return chain;
      },
      maxTimeMS(ms) {
        const parsed = Number(ms);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error(`[MockHarness] maxTimeMS() requires positive milliseconds, received: ${ms}`);
        }
        maxTimeMsVal = Math.floor(parsed);
        return chain;
      },
      session() { return chain; },
      lean() { return chain; },
      cursor(opts = {}) {
        const optBatch = opts && opts.batchSize !== undefined ? Number(opts.batchSize) : null;
        const effectiveBatch = Number.isFinite(optBatch) && optBatch > 0 ? Math.floor(optBatch) : batchSizeVal;
        if (!effectiveBatch || effectiveBatch <= 0) {
          throw new Error('[MockHarness] Product cursor() requires a positive bounded batchSize.');
        }

        const snapshotIds = getMatchingSorted().map((d) => String(d._id));
        const liveDocById = new Map(sourceDocs.map((d) => [String(d._id), d]));
        let cursorIdx = 0;
        let currentBatchBuffer = [];
        let batchOffset = 0;
        let closed = false;

        if (collectionName === 'Product' && !single) {
          telemetry.productFindCalls += 1;
          telemetry.productFindLimits.push(limitCount);
          telemetry.productBatchSizes.push(effectiveBatch);
          telemetry.cursorOpens += 1;
          telemetry.activeOpenCursors += 1;
        }

        const cursorObj = {
          async next() {
            if (closed) return null;
            if (activeSearchHook && activeSearchHook.failAtCursorDocIndex !== undefined && cursorIdx === activeSearchHook.failAtCursorDocIndex) {
              throw activeSearchHook.failWithError || new Error('[MockHarness] Simulated cursor read failure');
            }
            if (activeSearchHook && typeof activeSearchHook.onCursorStep === 'function') {
              activeSearchHook.onCursorStep({ cursorIdx, products: sourceDocs, productsById: stores.productsById });
            }

            if (batchOffset >= currentBatchBuffer.length) {
              if (cursorIdx >= snapshotIds.length) {
                if (activeSearchHook && typeof activeSearchHook.onCursorExhausted === 'function') {
                  activeSearchHook.onCursorExhausted({ cursorIdx, products: sourceDocs, productsById: stores.productsById });
                }
                return null;
              }
              const batchIdSlice = snapshotIds.slice(cursorIdx, cursorIdx + effectiveBatch);
              currentBatchBuffer = [];
              for (const idStr of batchIdSlice) {
                const live = liveDocById.get(idStr);
                if (live) currentBatchBuffer.push(transformDoc(live));
              }
              batchOffset = 0;
              if (collectionName === 'Product' && currentBatchBuffer.length > telemetry.maxRetainedBatchSize) {
                telemetry.maxRetainedBatchSize = currentBatchBuffer.length;
              }
              if (currentBatchBuffer.length === 0) {
                cursorIdx += batchIdSlice.length;
                return cursorObj.next();
              }
            }

            const item = currentBatchBuffer[batchOffset];
            batchOffset += 1;
            cursorIdx += 1;
            if (collectionName === 'Product' && !single) {
              telemetry.productDocsReturned += 1;
            }
            if (cursorIdx >= snapshotIds.length && activeSearchHook && typeof activeSearchHook.onCursorExhausted === 'function') {
              activeSearchHook.onCursorExhausted({ cursorIdx, products: sourceDocs, productsById: stores.productsById });
            }
            return item;
          },
          async close() {
            if (closed) return;
            closed = true;
            currentBatchBuffer = [];
            if (collectionName === 'Product' && !single) {
              telemetry.cursorCloses += 1;
              telemetry.activeOpenCursors = Math.max(0, telemetry.activeOpenCursors - 1);
            }
          },
          [Symbol.asyncIterator]() {
            return {
              async next() {
                const value = await cursorObj.next();
                if (value === null) return { value: undefined, done: true };
                return { value, done: false };
              },
              async return() {
                await cursorObj.close();
                return { value: undefined, done: true };
              }
            };
          }
        };

        return cursorObj;
      },
      then(resolve, reject) {
        try {
          const out = execute();
          const attachSave = (d) => {
            if (!d || typeof d !== 'object' || Array.isArray(d)) return d;
            d.save = async () => d;
            d.populate = async (pathOrObj, sel) => applyPopulateSpec(d, typeof pathOrObj === 'string' ? { path: pathOrObj, select: sel } : pathOrObj, stores);
            return d;
          };
          if (single && out) attachSave(out);
          else if (Array.isArray(out)) out.forEach(attachSave);
          return Promise.resolve(out).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      }
    };
    return chain;
  }

  function createModelMock(name, docs) {
    return {
      find(filter = {}) {
        telemetry.findCalls += 1;
        return buildQueryChain(name, docs, filter, false);
      },
      findOne(filter = {}) {
        telemetry.findOneCalls += 1;
        return buildQueryChain(name, docs, filter, true);
      },
      findById(id) {
        telemetry.findOneCalls += 1;
        return buildQueryChain(name, docs, { _id: id }, true);
      },
      async countDocuments(filter = {}) {
        telemetry.countDocumentsCalls += 1;
        return docs.filter((doc) => matchMongoFilter(doc, filter)).length;
      },
      async distinct(field, filter = {}) {
        telemetry.distinctCalls += 1;
        const matched = docs.filter((doc) => matchMongoFilter(doc, filter));
        const seen = new Set();
        const out = [];
        for (const doc of matched) {
          const val = doc[field];
          if (val !== undefined && val !== null && !seen.has(String(val))) {
            seen.add(String(val));
            out.push(val);
          }
        }
        return out;
      },
      async aggregate(pipeline = []) {
        telemetry.aggregateCalls += 1;
        let current = cloneDeep(docs);
        for (const stage of pipeline) {
          if (stage.$match) {
            current = current.filter((d) => matchMongoFilter(d, stage.$match));
          } else if (stage.$group && name === 'Product') {
            // Supports merchant summary aggregation used in GET /api/products/merchant
            const g = {
              _id: null,
              total: current.length,
              available: current.filter((p) => Boolean(p.isAvailable)).length,
              unavailable: current.filter((p) => !p.isAvailable).length,
              outOfStock: current.filter((p) => Boolean(p.isAvailable) && Number(p.stock || 0) <= 0).length,
              lowStock: current.filter((p) => Boolean(p.isAvailable) && Number(p.stock || 0) > 0 && Number(p.stock || 0) <= 5).length
            };
            current = current.length > 0 ? [g] : [];
          } else {
            throw new Error(`[MockHarness] Unsupported aggregate stage keys: ${Object.keys(stage).join(', ')}`);
          }
        }
        return current;
      },
      async create(input) {
        const makeRecord = (obj) => {
          const rec = {
            _id: obj._id || new mongoose.Types.ObjectId(),
            ...cloneDeep(obj)
          };
          if (name === 'Product' && rec.catalogSource === undefined) {
            rec.catalogSource = 'merchant_catalog';
          }
          rec.save = async () => rec;
          rec.populate = async (pathOrObj, sel) => {
            const populated = applyPopulateSpec(rec, typeof pathOrObj === 'string' ? { path: pathOrObj, select: sel } : pathOrObj, stores);
            Object.assign(rec, populated);
            return rec;
          };
          docs.push(rec);
          if (name === 'Order') ordersById.set(String(rec._id), rec);
          if (name === 'Product') productsById.set(String(rec._id), rec);
          return rec;
        };
        if (Array.isArray(input)) {
          return input.map(makeRecord);
        }
        return makeRecord(input);
      },
      async findByIdAndUpdate(id, update = {}, options = {}) {
        const idx = docs.findIndex((d) => String(d._id) === String(id));
        if (idx === -1) return null;
        const before = cloneDeep(docs[idx]);
        docs[idx] = applyMongoUpdate(docs[idx], update);
        if (name === 'Product') productsById.set(String(docs[idx]._id), docs[idx]);
        if (name === 'Order') ordersById.set(String(docs[idx]._id), docs[idx]);
        return options.new === false ? before : cloneDeep(docs[idx]);
      },
      async findOneAndUpdate(filter = {}, update = {}, options = {}) {
        const idx = docs.findIndex((d) => matchMongoFilter(d, filter));
        if (idx === -1) return null;
        const before = cloneDeep(docs[idx]);
        docs[idx] = applyMongoUpdate(docs[idx], update);
        if (name === 'Product') productsById.set(String(docs[idx]._id), docs[idx]);
        if (name === 'Order') ordersById.set(String(docs[idx]._id), docs[idx]);
        const returnAfter = options.new !== false && options.returnDocument !== 'before';
        return returnAfter ? cloneDeep(docs[idx]) : before;
      },
      async updateOne(filter = {}, update = {}) {
        const idx = docs.findIndex((d) => matchMongoFilter(d, filter));
        if (idx === -1) return { matchedCount: 0, modifiedCount: 0, nModified: 0 };
        docs[idx] = applyMongoUpdate(docs[idx], update);
        if (name === 'Product') productsById.set(String(docs[idx]._id), docs[idx]);
        if (name === 'Order') ordersById.set(String(docs[idx]._id), docs[idx]);
        return { matchedCount: 1, modifiedCount: 1, nModified: 1 };
      },
      async findByIdAndDelete(id) {
        const idx = docs.findIndex((d) => String(d._id) === String(id));
        if (idx === -1) return null;
        const [removed] = docs.splice(idx, 1);
        if (name === 'Product') productsById.delete(String(id));
        if (name === 'Order') ordersById.delete(String(id));
        return cloneDeep(removed);
      },
      async updateMany(filter = {}, update = {}) {
        let matchedCount = 0;
        let modifiedCount = 0;
        for (let i = 0; i < docs.length; i++) {
          if (matchMongoFilter(docs[i], filter)) {
            matchedCount += 1;
            docs[i] = applyMongoUpdate(docs[i], update);
            if (name === 'Product') productsById.set(String(docs[i]._id), docs[i]);
            if (name === 'Order') ordersById.set(String(docs[i]._id), docs[i]);
            modifiedCount += 1;
          }
        }
        return { matchedCount, modifiedCount, nModified: modifiedCount };
      }
    };
  }

  const ProductMock = createModelMock('Product', products);
  const ShopMock = createModelMock('Shop', shops);
  const TownMock = createModelMock('Town', towns);
  const ReviewMock = createModelMock('Review', reviews);
  const UserMock = createModelMock('User', users);
  const SlipMock = createModelMock('ShoppingSlip', slips);
  const OrderMock = createModelMock('Order', orders);
  const WishlistMock = createModelMock('Wishlist', wishlists);

  const originalLoad = Module._load;
  const middlewarePath = require.resolve('../src/middleware');
  const productsRoutePath = require.resolve('../src/routes/products');
  const slipsRoutePath = require.resolve('../src/routes/slips');
  const wishlistRoutePath = require.resolve('../src/routes/wishlist');
  delete require.cache[middlewarePath];
  delete require.cache[productsRoutePath];
  delete require.cache[slipsRoutePath];
  delete require.cache[wishlistRoutePath];

  Module._load = function (request, parent, isMain) {
    if (request === '../models/Product' || request === './models/Product') return ProductMock;
    if (request === '../models/Shop' || request === './models/Shop') return ShopMock;
    if (request === '../models/Town' || request === './models/Town') return TownMock;
    if (request === '../models/Review' || request === './models/Review') return ReviewMock;
    if (request === '../models/User' || request === './models/User') return UserMock;
    if (request === '../models/ShoppingSlip' || request === './models/ShoppingSlip') return SlipMock;
    if (request === '../models/Order' || request === './models/Order') return OrderMock;
    if (request === '../models/Wishlist' || request === './models/Wishlist') return WishlistMock;
    if (request === '../services/googleRoutesService') {
      return { getRoadDistanceAndDuration: async () => null };
    }
    if (request === '../services/deliveryPricingService') {
      return { calculateDeliveryFee: async () => ({ distanceKm: 1.0, ratePerKm: 8, deliveryFee: 20 }) };
    }
    if (request === '../services/notificationService') {
      return { createNotification: async () => ({}), notify: async () => {}, sendToRole: async () => {} };
    }
    if (request === '../services/orderEvents') {
      return {
        emitOrderCreated: () => {},
        emitOrderUpdated: () => {},
        emitOrderConfirmed: () => {},
        notifyManagersWebPush: async () => {}
      };
    }
    if (request === '../socket') {
      return { getIO: () => ({ emit: () => {}, to: () => ({ emit: () => {} }) }) };
    }
    return originalLoad.apply(this, arguments);
  };

  let productsRouter;
  let slipsRouter;
  let wishlistRouter;
  let productSearchService;
  try {
    productsRouter = require('../src/routes/products');
    slipsRouter = require('../src/routes/slips');
    wishlistRouter = require('../src/routes/wishlist');
    productSearchService = require('../src/services/productSearchService');
  } finally {
    Module._load = originalLoad;
  }

  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);
  app.use('/api/slips', slipsRouter);
  app.use('/api/wishlist', wishlistRouter);
  app.use((err, _req, res, _next) => {
    res.status(err?.statusCode || 500).json({ success: false, message: err?.message || 'Error' });
  });

  function dispatch(method, urlPath, headers = {}, bodyObj = null) {
    return new Promise((resolve, reject) => {
      const req = new PassThrough();
      const buf =
        bodyObj === null || bodyObj === undefined
          ? Buffer.alloc(0)
          : Buffer.from(typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj), 'utf8');
      req.method = method;
      req.url = urlPath;
      req.originalUrl = urlPath;
      req.headers = Object.fromEntries(
        Object.entries({
          ...(bodyObj !== null ? { 'content-type': 'application/json', 'content-length': String(buf.length) } : {}),
          ...headers
        }).map(([k, v]) => [k.toLowerCase(), v])
      );
      req.connection = { remoteAddress: '127.0.0.1' };
      req.socket = req.connection;

      const chunks = [];
      const resHeaders = {};
      const res = {
        statusCode: 200,
        locals: {},
        headersSent: false,
        writableEnded: false,
        _closeListeners: [],
        on(ev, fn) {
          if (ev === 'close' && typeof fn === 'function') this._closeListeners.push(fn);
          return this;
        },
        removeListener(ev, fn) {
          if (ev === 'close') this._closeListeners = this._closeListeners.filter((f) => f !== fn);
          return this;
        },
        emitClose() {
          for (const fn of [...this._closeListeners]) fn();
        },
        setHeader: (k, v) => { resHeaders[k.toLowerCase()] = v; },
        getHeader: (k) => resHeaders[k.toLowerCase()],
        removeHeader: (k) => { delete resHeaders[k.toLowerCase()]; },
        status(code) { this.statusCode = code; return this; },
        set(k, v) { this.setHeader(k, v); return this; },
        json(obj) {
          this.setHeader('content-type', 'application/json');
          this.end(JSON.stringify(obj));
          return this;
        },
        send(val) {
          this.end(typeof val === 'string' || Buffer.isBuffer(val) ? val : JSON.stringify(val));
          return this;
        },
        end(chunk) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          this.headersSent = true;
          this.writableEnded = true;
          const text = Buffer.concat(chunks).toString('utf8');
          let body = null;
          try { body = JSON.parse(text); } catch { body = null; }
          resolve({ status: this.statusCode, headers: { ...resHeaders }, body, text });
        }
      };

      app.handle(req, res, (err) => {
        if (err) return reject(err);
        if (!res.headersSent) {
          res.statusCode = 404;
          res.end(JSON.stringify({ success: false, message: 'Not Found' }));
        }
      });

      process.nextTick(() => {
        if (buf.length > 0) PassThrough.prototype.push.call(req, buf);
        PassThrough.prototype.push.call(req, null);
      });
    });
  }

  function makeAuthHeader(userId) {
    const token = jwt.sign({ sub: String(userId) }, process.env.JWT_SECRET, { expiresIn: '1h' });
    return { Authorization: `Bearer ${token}` };
  }

  return {
    app,
    dispatch,
    makeAuthHeader,
    telemetry,
    productSearchService,
    setSearchCursorHook(hook) { activeSearchHook = hook || null; },
    mocks: { matchMongoFilter, applySelectProjection, ProductMock, ShopMock, TownMock, SlipMock, OrderMock, WishlistMock },
    stores: { products, shops, towns, slips, orders, users, wishlists }
  };
}

module.exports = {
  createIsolatedSearchContext,
  installGlobalIsolationGuards,
  matchMongoFilter,
  applySelectProjection
};
