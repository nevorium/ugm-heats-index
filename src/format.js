// Pemformatan angka dan teks untuk tampilan berbahasa Indonesia.

const MINUS = '\u2212';

/** Angka dengan koma desimal (gaya Indonesia), mis. 51,28 atau −0,15. */
export function fmtNum(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const text = value.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (text.startsWith('-')) {
    const digits = text.slice(1);
    return Number(digits.replace(',', '.')) === 0 ? digits : MINUS + digits;
  }
  return text;
}

/** Rentang kelas, mis. 37,22 – 40,59. */
export function fmtRange(lower, upper, decimals = 2) {
  return `${fmtNum(lower, decimals)} – ${fmtNum(upper, decimals)}`;
}

/** Koordinat derajat desimal dengan arah mata angin. */
export function fmtLatLng(lat, lng) {
  return `${fmtNum(Math.abs(lat), 4)}° ${lat < 0 ? 'LS' : 'LU'}, ${fmtNum(Math.abs(lng), 4)}° ${lng < 0 ? 'BB' : 'BT'}`;
}

export function hexToRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}
