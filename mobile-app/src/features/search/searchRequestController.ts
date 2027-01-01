export const DEFAULT_SEARCH_DEBOUNCE_MS = 300;

export interface RequestAttempt {
  requestId: number;
  signal: AbortSignal;
}

export interface RequestChannel {
  begin: () => RequestAttempt;
  isCurrent: (requestId: number, signal?: AbortSignal) => boolean;
  cancel: () => void;
  dispose: () => void;
  getCurrentId: () => number;
}

/**
 * Creates an isolated monotonic + AbortController request lifecycle channel.
 * Each channel (suggestions, search, pagination, storefront) cancels only its
 * own obsolete in-flight request without interfering with sibling channels.
 */
export function createRequestChannel(): RequestChannel {
  let currentId = 0;
  let activeController: AbortController | null = null;
  let disposed = false;

  const cancel = () => {
    currentId += 1;
    if (activeController) {
      try {
        activeController.abort();
      } catch {
        // Ignore environment-specific abort errors
      }
      activeController = null;
    }
  };

  const begin = (): RequestAttempt => {
    cancel();
    const controller = new AbortController();
    activeController = controller;
    return {
      requestId: currentId,
      signal: controller.signal
    };
  };

  const isCurrent = (requestId: number, signal?: AbortSignal): boolean => {
    if (disposed) return false;
    if (currentId !== requestId) return false;
    if (signal && signal.aborted) return false;
    return true;
  };

  const dispose = () => {
    disposed = true;
    cancel();
  };

  const getCurrentId = () => currentId;

  return {
    begin,
    isCurrent,
    cancel,
    dispose,
    getCurrentId
  };
}

/**
 * Merges paginated product pages deterministically without duplicating product IDs
 * while keeping distinct store-specific listings separate (each store SKU has its own ID).
 */
export function mergePaginatedProducts<T extends { id?: string; _id?: string }>(
  existing: T[],
  incoming: T[],
  isFresh: boolean
): T[] {
  const safeIncoming = Array.isArray(incoming) ? incoming : [];
  const seen = new Set<string>();
  const result: T[] = [];

  if (!isFresh && Array.isArray(existing)) {
    for (const item of existing) {
      const key = String(item?.id || item?._id || '');
      if (key) seen.add(key);
      result.push(item);
    }
  }

  for (const item of safeIncoming) {
    const key = String(item?.id || item?._id || '');
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    result.push(item);
  }

  return result;
}

/**
 * Backward-compatible closed-shop detector for additive backend fields.
 * Returns true ONLY when the backend explicitly marks isAcceptingOrders === false.
 */
export function isClosedShopProduct(
  product?: { shop?: { isAcceptingOrders?: boolean } | string } | null
): boolean {
  if (!product || !product.shop || typeof product.shop !== 'object') return false;
  return product.shop.isAcceptingOrders === false;
}

export function isClosedShopSuggestion(
  suggestion?: { shopIsAcceptingOrders?: boolean } | null
): boolean {
  if (!suggestion) return false;
  return suggestion.shopIsAcceptingOrders === false;
}
