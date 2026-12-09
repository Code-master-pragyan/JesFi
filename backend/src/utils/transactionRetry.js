/**
 * Retries MongoDB ACID transaction callbacks when a transient write conflict
 * (code 112 / TransientTransactionError) occurs under concurrent load.
 */
function isTransientTransactionError(err) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError')) {
    return true;
  }
  if (Array.isArray(err.errorLabels) && err.errorLabels.includes('TransientTransactionError')) {
    return true;
  }
  return err.code === 112;
}

async function runWithTransactionRetry(fn, maxRetries = 3) {
  let attempt = 0;

  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientTransactionError(err)) {
        throw err;
      }
      attempt += 1;
      const delayMs = 25 * attempt + Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

module.exports = {
  isTransientTransactionError,
  runWithTransactionRetry
};
