const IST_OFFSET_MS = 330 * 60 * 1000;

export function getIstDateStr(date = new Date()) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIstDateStr() {
  return getIstDateStr(new Date());
}

export function getYesterdayIstDateStr() {
  return getIstDateStr(new Date(Date.now() - 24 * 60 * 60 * 1000));
}

export function formatDateDisplayLabel(dateStr) {
  if (!dateStr) return 'Today';
  const today = getTodayIstDateStr();
  const yesterday = getYesterdayIstDateStr();
  if (dateStr === today) return 'Today';
  if (dateStr === yesterday) return 'Yesterday';

  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

export function formatTimeIst(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  });
}

export function formatKm(km) {
  const num = Number(km) || 0;
  return `${num.toFixed(1)} km`;
}
