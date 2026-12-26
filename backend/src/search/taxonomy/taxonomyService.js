'use strict';

/**
 * Pure Deterministic Product Taxonomy & Alias Lookup Service (Phase 2B.1)
 *
 * Guarantees:
 * - Zero database access, zero network calls, zero external dependencies.
 * - Precomputed lookup maps for O(1) runtime access without mutating shared definitions.
 * - Unicode-aware (NFC) phrase normalization for English, Hindi, Hinglish, and Assamese inputs.
 */

const {
  TAXONOMY_VERSION,
  SUPPORTED_NODE_TYPES,
  RAW_TAXONOMY_NODES
} = require('./productTaxonomy');

const {
  EXACT_EQUIVALENT_ALIASES,
  TRANSLITERATION_ALIASES,
  SPELLING_VARIANT_ALIASES,
  CATEGORY_ALIASES,
  AMBIGUOUS_ALIASES,
  UNVERIFIED_REVIEW_ALIASES,
  RELATED_AND_OCCASION_EXTENSION_POINTS
} = require('./searchAliases');

const TAXONOMY_ID_REGEX = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

function normalizeUnicodeLookupText(input) {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s.&-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidTaxonomyIdFormat(id) {
  return typeof id === 'string' && id.length >= 2 && id.length <= 80 && TAXONOMY_ID_REGEX.test(id);
}

/**
 * Validates any taxonomy node list + alias set against structural invariants:
 * - Duplicate IDs
 * - Invalid ID format
 * - Empty labels or invalid nodeType / taxonomyVersion
 * - Self-parent or missing parent references
 * - Parent-child cycles
 * - Invalid or unresolvable aliases & ambiguous alias conflicts
 */
function validateTaxonomy(nodes = RAW_TAXONOMY_NODES, aliasGroups = null) {
  const errors = [];
  const warnings = [];
  const byId = new Map();

  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { valid: false, errors: ['Taxonomy definition must be a non-empty array.'], warnings };
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!node || typeof node !== 'object') {
      errors.push(`Node at index ${i} must be an object.`);
      continue;
    }

    if (!isValidTaxonomyIdFormat(node.id)) {
      errors.push(`Invalid taxonomy ID format '${String(node.id)}' at index ${i}.`);
    }

    if (byId.has(node.id)) {
      errors.push(`Duplicate taxonomy ID '${node.id}' detected.`);
    } else if (node.id) {
      byId.set(node.id, node);
    }

    if (typeof node.label !== 'string' || !node.label.trim()) {
      errors.push(`Taxonomy node '${String(node.id)}' has an empty or missing label.`);
    }

    if (!SUPPORTED_NODE_TYPES.includes(node.nodeType)) {
      errors.push(`Taxonomy node '${String(node.id)}' has invalid nodeType '${String(node.nodeType)}'.`);
    }

    if (node.taxonomyVersion !== TAXONOMY_VERSION) {
      errors.push(`Taxonomy node '${String(node.id)}' has unsupported taxonomyVersion '${String(node.taxonomyVersion)}' (expected '${TAXONOMY_VERSION}').`);
    }

    if (node.parentId !== null && node.parentId !== undefined && typeof node.parentId !== 'string') {
      errors.push(`Taxonomy node '${String(node.id)}' has non-string parentId.`);
    }

    if (node.parentId && node.parentId === node.id) {
      errors.push(`Taxonomy node '${node.id}' cannot be its own parent.`);
    }

    if (node.nodeType === 'root' && node.parentId !== null) {
      errors.push(`Root taxonomy node '${node.id}' must have parentId === null.`);
    }

    if (node.nodeType !== 'root' && !node.parentId) {
      errors.push(`Non-root taxonomy node '${String(node.id)}' must reference a valid parentId.`);
    }

    if (!Array.isArray(node.aliases)) {
      errors.push(`Taxonomy node '${String(node.id)}' aliases must be an array.`);
    } else {
      for (const a of node.aliases) {
        if (typeof a !== 'string' || !a.trim()) {
          errors.push(`Taxonomy node '${String(node.id)}' contains invalid empty/non-string alias.`);
        }
      }
    }
  }

  // Parent existence & cycle detection
  for (const node of nodes) {
    if (!node || !node.id || !node.parentId) continue;
    if (!byId.has(node.parentId)) {
      errors.push(`Taxonomy node '${node.id}' references missing parentId '${node.parentId}'.`);
      continue;
    }

    const visited = new Set([node.id]);
    let currParentId = node.parentId;
    while (currParentId) {
      if (visited.has(currParentId)) {
        errors.push(`Cycle detected in taxonomy hierarchy involving '${currParentId}'.`);
        break;
      }
      visited.add(currParentId);
      const pNode = byId.get(currParentId);
      currParentId = pNode ? pNode.parentId : null;
    }
  }

  // Validate alias dictionary entries
  const groups = aliasGroups || {
    exactEquivalents: EXACT_EQUIVALENT_ALIASES,
    transliterationVariants: TRANSLITERATION_ALIASES,
    spellingVariants: SPELLING_VARIANT_ALIASES,
    categoryAliases: CATEGORY_ALIASES,
    ambiguousTerms: AMBIGUOUS_ALIASES,
    unverifiedAliases: UNVERIFIED_REVIEW_ALIASES
  };

  const singleTargetLists = [
    ['exact_equivalent', groups.exactEquivalents || []],
    ['transliteration_variant', groups.transliterationVariants || []],
    ['spelling_variant', groups.spellingVariants || []],
    ['category_alias', groups.categoryAliases || []]
  ];

  const seenCanonicalAliasNodes = new Map();
  for (const [kind, entries] of singleTargetLists) {
    for (const entry of entries) {
      if (!entry || typeof entry.alias !== 'string' || !entry.alias.trim()) {
        errors.push(`Invalid alias entry in ${kind}: missing non-empty alias.`);
        continue;
      }
      if (!Array.isArray(entry.taxonomyIds) || entry.taxonomyIds.length === 0) {
        errors.push(`Alias '${entry.alias}' in ${kind} must target at least one taxonomyId.`);
        continue;
      }
      for (const tid of entry.taxonomyIds) {
        if (!byId.has(tid)) {
          errors.push(`Alias '${entry.alias}' references unknown taxonomyId '${tid}'.`);
        }
      }
      const norm = normalizeUnicodeLookupText(entry.alias);
      const prevSet = seenCanonicalAliasNodes.get(norm) || new Set();
      entry.taxonomyIds.forEach((id) => prevSet.add(id));
      seenCanonicalAliasNodes.set(norm, prevSet);
    }
  }

  for (const amb of (groups.ambiguousTerms || [])) {
    if (!amb || typeof amb.alias !== 'string' || !amb.alias.trim()) {
      errors.push('Invalid entry in ambiguousTerms.');
      continue;
    }
    if (!Array.isArray(amb.ambiguityCandidates) || amb.ambiguityCandidates.length === 0) {
      errors.push(`Ambiguous alias '${amb.alias}' must list ambiguityCandidates.`);
      continue;
    }
    for (const tid of amb.ambiguityCandidates) {
      if (!byId.has(tid)) {
        errors.push(`Ambiguous alias '${amb.alias}' references unknown taxonomyId '${tid}'.`);
      }
    }
  }

  for (const [normAlias, targetSet] of seenCanonicalAliasNodes.entries()) {
    const isDeclaredAmbiguous = (groups.ambiguousTerms || []).some(
      (a) => normalizeUnicodeLookupText(a.alias) === normAlias
    );
    if (targetSet.size > 1 && !isDeclaredAmbiguous) {
      errors.push(`Alias '${normAlias}' maps to multiple taxonomy nodes (${Array.from(targetSet).join(', ')}) without explicit ambiguousTerms declaration.`);
    }
  }

  return {
    valid: errors.length === 0,
    taxonomyVersion: TAXONOMY_VERSION,
    nodeCount: nodes.length,
    errors,
    warnings
  };
}

// =========================================================================
// PRECOMPUTED READ-ONLY INDEXES
// =========================================================================
const NODE_BY_ID = new Map();
const CHILDREN_BY_ID = new Map();
let MAX_DEPTH = 0;

for (const node of RAW_TAXONOMY_NODES) {
  NODE_BY_ID.set(node.id, node);
  if (!CHILDREN_BY_ID.has(node.id)) {
    CHILDREN_BY_ID.set(node.id, []);
  }
}

for (const node of RAW_TAXONOMY_NODES) {
  if (node.parentId && CHILDREN_BY_ID.has(node.parentId)) {
    CHILDREN_BY_ID.get(node.parentId).push(node);
  }
}

for (const children of CHILDREN_BY_ID.values()) {
  children.sort((a, b) => a.id.localeCompare(b.id));
  Object.freeze(children);
}

for (const node of RAW_TAXONOMY_NODES) {
  let depth = 1;
  let curr = node;
  while (curr && curr.parentId) {
    depth += 1;
    curr = NODE_BY_ID.get(curr.parentId);
  }
  if (depth > MAX_DEPTH) MAX_DEPTH = depth;
}

function buildAliasLookupIndex() {
  const index = new Map();

  const registerRecord = (normKey, record) => {
    if (!normKey) return;
    index.set(normKey, Object.freeze(record));
  };

  for (const entry of AMBIGUOUS_ALIASES) {
    const isPhraseGuardedSingle = entry.boundaryMode === 'phrase_guard';
    registerRecord(normalizeUnicodeLookupText(entry.alias), {
      matched: true,
      matchType: isPhraseGuardedSingle ? 'phrase_guarded_term' : 'ambiguous_term',
      canonicalTerm: isPhraseGuardedSingle ? entry.alias : null,
      taxonomyIds: isPhraseGuardedSingle ? Object.freeze([...entry.ambiguityCandidates]) : Object.freeze([]),
      ambiguous: !isPhraseGuardedSingle,
      ambiguityCandidates: Object.freeze([...entry.ambiguityCandidates]),
      excludedPhraseContexts: Object.freeze([...(entry.excludedPhraseContexts || [])]),
      boundaryMode: entry.boundaryMode || 'exact',
      verified: true,
      requiresReview: false,
      reason: entry.reason
    });
  }

  const registerGroup = (list, matchType) => {
    for (const entry of list) {
      const key = normalizeUnicodeLookupText(entry.alias);
      if (index.has(key)) continue;
      registerRecord(key, {
        matched: true,
        matchType,
        canonicalTerm: entry.canonicalTerm,
        taxonomyIds: Object.freeze([...entry.taxonomyIds]),
        ambiguous: false,
        ambiguityCandidates: Object.freeze([]),
        excludedPhraseContexts: Object.freeze([...(entry.excludedContexts || [])]),
        boundaryMode: entry.boundaryMode || 'phrase',
        language: entry.language,
        verified: entry.verified !== false,
        requiresReview: false
      });
    }
  };

  registerGroup(CATEGORY_ALIASES, 'category_alias');
  registerGroup(EXACT_EQUIVALENT_ALIASES, 'exact_equivalent');
  registerGroup(TRANSLITERATION_ALIASES, 'transliteration_variant');
  registerGroup(SPELLING_VARIANT_ALIASES, 'spelling_variant');

  // Register unverified review-pending aliases explicitly marked requiresReview: true, verified: false
  for (const pending of UNVERIFIED_REVIEW_ALIASES) {
    const key = normalizeUnicodeLookupText(pending.alias);
    if (index.has(key)) continue;
    registerRecord(key, {
      matched: false, // Not treated as authoritative until verified
      matchType: 'unverified_review_candidate',
      canonicalTerm: null,
      proposedCanonicalTerm: pending.proposedCanonicalTerm,
      taxonomyIds: Object.freeze([]),
      proposedTaxonomyIds: Object.freeze([...pending.proposedTaxonomyIds]),
      ambiguous: false,
      ambiguityCandidates: Object.freeze([]),
      verified: false,
      requiresReview: true,
      note: pending.note
    });
  }

  // Register node-level aliases where not already covered
  for (const node of RAW_TAXONOMY_NODES) {
    for (const rawAlias of node.aliases) {
      const key = normalizeUnicodeLookupText(rawAlias);
      if (!key || index.has(key)) continue;
      registerRecord(key, {
        matched: true,
        matchType: node.nodeType === 'category' || node.nodeType === 'root' ? 'category_alias' : 'node_alias',
        canonicalTerm: node.label,
        taxonomyIds: Object.freeze([node.id]),
        ambiguous: false,
        ambiguityCandidates: Object.freeze([]),
        excludedPhraseContexts: Object.freeze([]),
        boundaryMode: 'phrase',
        language: 'en',
        verified: true,
        requiresReview: false
      });
    }
  }

  return index;
}

const ALIAS_LOOKUP_INDEX = buildAliasLookupIndex();

// =========================================================================
// PUBLIC PURE DETERMINISTIC UTILITIES
// =========================================================================

function getTaxonomyVersion() {
  return TAXONOMY_VERSION;
}

function listTaxonomyNodes() {
  return RAW_TAXONOMY_NODES;
}

function getTaxonomyStats() {
  return Object.freeze({
    taxonomyVersion: TAXONOMY_VERSION,
    nodeCount: RAW_TAXONOMY_NODES.length,
    rootCount: RAW_TAXONOMY_NODES.filter((n) => n.nodeType === 'root').length,
    categoryCount: RAW_TAXONOMY_NODES.filter((n) => n.nodeType === 'category').length,
    leafCount: RAW_TAXONOMY_NODES.filter((n) => n.nodeType === 'leaf').length,
    maxDepth: MAX_DEPTH
  });
}

function getTaxonomyNode(id) {
  if (typeof id !== 'string' || !id) return null;
  return NODE_BY_ID.get(id) || null;
}

function getTaxonomyChildren(id) {
  if (typeof id !== 'string' || !id || !NODE_BY_ID.has(id)) return [];
  return CHILDREN_BY_ID.get(id) || [];
}

/**
 * Returns ancestor nodes ordered deterministically from nearest parent up to root.
 */
function getTaxonomyAncestors(id) {
  const start = getTaxonomyNode(id);
  if (!start) return [];
  const ancestors = [];
  let currParentId = start.parentId;
  while (currParentId) {
    const parent = NODE_BY_ID.get(currParentId);
    if (!parent) break;
    ancestors.push(parent);
    currParentId = parent.parentId;
  }
  return ancestors;
}

/**
 * Returns all descendant nodes deterministically in breadth-first sorted ID order.
 */
function getTaxonomyDescendants(id) {
  if (!getTaxonomyNode(id)) return [];
  const descendants = [];
  const queue = [...getTaxonomyChildren(id)];
  while (queue.length > 0) {
    const curr = queue.shift();
    descendants.push(curr);
    const kids = CHILDREN_BY_ID.get(curr.id) || [];
    for (const kid of kids) {
      queue.push(kid);
    }
  }
  return descendants.sort((a, b) => a.id.localeCompare(b.id));
}

function isDescendantOf(childId, ancestorId) {
  if (typeof childId !== 'string' || typeof ancestorId !== 'string') return false;
  if (!NODE_BY_ID.has(childId) || !NODE_BY_ID.has(ancestorId) || childId === ancestorId) {
    return false;
  }
  return getTaxonomyAncestors(childId).some((anc) => anc.id === ancestorId);
}

/**
 * Resolves a query or phrase against the verified alias dictionary.
 * Does NOT perform unrestricted substring replacement:
 * - "tea tree face wash" resolves to face_wash, NOT drinking tea
 * - "milk chocolate" resolves to chocolates_sweets, NOT plain milk
 * - "oil" returns ambiguous: true with multiple candidate IDs and empty taxonomyIds
 */
function resolveTaxonomyAlias(text) {
  const queryNormalized = normalizeUnicodeLookupText(text);
  if (!queryNormalized) {
    return {
      matched: false,
      queryNormalized: '',
      matchType: 'none',
      canonicalTerm: null,
      taxonomyIds: [],
      ambiguous: false,
      ambiguityCandidates: [],
      verified: false,
      requiresReview: false
    };
  }

  const direct = ALIAS_LOOKUP_INDEX.get(queryNormalized);
  if (direct) {
    return {
      ...direct,
      queryNormalized
    };
  }

  return {
    matched: false,
    queryNormalized,
    matchType: 'unknown',
    canonicalTerm: null,
    taxonomyIds: [],
    ambiguous: false,
    ambiguityCandidates: [],
    verified: false,
    requiresReview: false
  };
}

function validateSearchMetaConsistency(searchMeta) {
  if (searchMeta === undefined || searchMeta === null) {
    return { valid: true, errors: [] };
  }
  const errors = [];
  const declaredVersion = searchMeta.taxonomyVersion;
  const shouldCheckKnownVersion = !declaredVersion || declaredVersion === TAXONOMY_VERSION;
  const ids = Array.isArray(searchMeta.taxonomyIds) ? searchMeta.taxonomyIds : [];

  if (ids.length > 8) {
    errors.push('searchMeta.taxonomyIds cannot exceed 8 items.');
  }
  const seen = new Set();
  for (const tid of ids) {
    if (!isValidTaxonomyIdFormat(tid)) {
      errors.push(`Invalid taxonomy ID format '${String(tid)}' in taxonomyIds.`);
      continue;
    }
    if (seen.has(tid)) {
      errors.push(`Duplicate taxonomy ID '${tid}' in searchMeta.taxonomyIds.`);
    }
    seen.add(tid);
    if (shouldCheckKnownVersion && !NODE_BY_ID.has(tid)) {
      errors.push(`Unknown taxonomy ID '${tid}' for taxonomyVersion '${TAXONOMY_VERSION}'.`);
    }
  }

  if (ids.includes('unclassified.unknown') && ids.length > 1) {
    errors.push('unclassified.unknown cannot coexist with classified taxonomy IDs.');
  }

  if (searchMeta.primaryTaxonomyId !== undefined && searchMeta.primaryTaxonomyId !== null) {
    const pid = searchMeta.primaryTaxonomyId;
    if (!isValidTaxonomyIdFormat(pid)) {
      errors.push(`Invalid primaryTaxonomyId format '${String(pid)}'.`);
    } else {
      if (shouldCheckKnownVersion && !NODE_BY_ID.has(pid)) {
        errors.push(`Unknown primaryTaxonomyId '${pid}' for taxonomyVersion '${TAXONOMY_VERSION}'.`);
      }
      if (ids.length > 0 && !ids.includes(pid)) {
        errors.push(`primaryTaxonomyId '${pid}' must belong to searchMeta.taxonomyIds.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function getOccasionExtensionPoints() {
  return RELATED_AND_OCCASION_EXTENSION_POINTS;
}

module.exports = {
  TAXONOMY_VERSION,
  isValidTaxonomyIdFormat,
  normalizeUnicodeLookupText,
  validateTaxonomy,
  getTaxonomyVersion,
  listTaxonomyNodes,
  getTaxonomyStats,
  getTaxonomyNode,
  getTaxonomyChildren,
  getTaxonomyAncestors,
  getTaxonomyDescendants,
  isDescendantOf,
  resolveTaxonomyAlias,
  validateSearchMetaConsistency,
  getOccasionExtensionPoints
};
