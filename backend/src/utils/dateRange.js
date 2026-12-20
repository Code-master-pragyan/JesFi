const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata (UTC+05:30)

/**
 * Format a Date as YYYY-MM-DD in IST (+05:30).
 * @param {Date} [date]
 * @returns {string}
 */
function formatDateInIST(date = new Date()) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Resolve a YYYY-MM-DD calendar day in IST (+05:30) into exact UTC start/end bounds.
 * Defaults to today in IST when dateStr is omitted.
 *
 * @param {string} [dateStr]
 * @returns {{ dateStr: string, startUtc: Date, endUtc: Date }}
 */
function resolveBusinessDayRange(dateStr) {
  let target = dateStr !== undefined && dateStr !== null ? String(dateStr).trim() : '';
  if (!target) {
    target = formatDateInIST(new Date());
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) {
    const err = new Error('Invalid date format. Expected YYYY-MM-DD.');
    err.status = 400;
    throw err;
  }

  const [y, m, d] = target.split('-').map(Number);
  const checkDate = new Date(Date.UTC(y, m - 1, d));
  if (
    checkDate.getUTCFullYear() !== y ||
    checkDate.getUTCMonth() !== m - 1 ||
    checkDate.getUTCDate() !== d
  ) {
    const err = new Error(`Invalid calendar date '${target}'.`);
    err.status = 400;
    throw err;
  }

  const startShiftedMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  const endShiftedMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999);

  return {
    dateStr: target,
    startUtc: new Date(startShiftedMs - IST_OFFSET_MS),
    endUtc: new Date(endShiftedMs - IST_OFFSET_MS)
  };
}

module.exports = {
  IST_OFFSET_MS,
  formatDateInIST,
  resolveBusinessDayRange
};
