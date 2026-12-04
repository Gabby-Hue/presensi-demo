// Posisi jam pada garis hari kerja.

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(/[:.]/).map(Number);
  return h * 60 + (m || 0);
};

/** Posisi 0..1 sebuah jam di antara start dan end. Shift malam (end lebih kecil dari start) dihitung lewat tengah malam. */
export function railPos(time: string, start: string, end: string): number {
  const s = toMin(start);
  const span = (toMin(end) - s + 1440) % 1440 || 1440;
  let t = (toMin(time) - s + 1440) % 1440;
  // Di luar jam kerja: pilih ujung yang lebih dekat (datang sebelum mulai = 0, pulang setelah selesai = 1).
  if (t > span) t = t - span < 1440 - t ? span : 0;
  return t / span;
}

/** "HH:mm" WIB dari waktu ISO. */
export function clockWIB(iso: string): string {
  const d = new Date(Date.parse(iso) + 7 * 3600e3);
  return Number.isNaN(d.getTime()) ? '00:00' : d.toISOString().slice(11, 16);
}

/** Nama zona waktu perangkat di Indonesia; kosong bila di luar WIB, WITA, WIT. */
export function zoneName(offset = new Date().getTimezoneOffset()): string {
  return ({ [-420]: 'WIB', [-480]: 'WITA', [-540]: 'WIT' } as Record<number, string>)[offset] || '';
}
