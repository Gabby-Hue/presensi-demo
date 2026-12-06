// Mesin terjemahan tanpa ketergantungan. Kunci kamus adalah kalimat Indonesia di layar; {1} menandai bagian yang berubah.
export type Dict = Record<string, string>;

const MONTHS: Dict = {
  Januari: 'January', Februari: 'February', Maret: 'March', April: 'April', Mei: 'May', Juni: 'June', Juli: 'July',
  Agustus: 'August', September: 'September', Oktober: 'October', November: 'November', Desember: 'December',
  Agu: 'Aug', Agt: 'Aug', Okt: 'Oct', Des: 'Dec',
};
const NAMES = Object.keys(MONTHS).join('|');
const DATE = new RegExp(`(\\d{1,2} )(${NAMES})\\b|\\b(${NAMES})( \\d{4})`, 'g');
const ONE = /(^|[^\d.,:\w-])1 (employees|requests|days|hours|minutes|companies|admins|departments|activities|people|points|times|shifts|meters|sessions|others|lines)\b/g;
const single = (w: string) => (w === 'people' ? 'person' : w === 'activities' ? 'activity' : w === 'companies' ? 'company' : w.slice(0, -1));

export function makeTranslator(dict: Dict) {
  const lower = new Map(Object.keys(dict).map((k) => [k.toLowerCase(), dict[k]]));
  // Pola dengan kata tetap terpanjang dicoba lebih dulu
  const patterns = Object.keys(dict)
    .filter((k) => k.includes('{1}'))
    .sort((a, b) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
    .map((k) => ({
      re: new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([\\s\\S]*?)') + '$', /^[a-z]/.test(k) ? '' : 'i'),
      order: (k.match(/\{\d\}/g) || []).map((m) => m[1]),
      to: dict[k],
    }));
  // Potongan di tengah kalimat tetap berhuruf kecil
  const fit = (from: string, to: string) =>
    /^[a-z]/.test(from) && /^[A-Z][a-z]/.test(to) ? to[0].toLowerCase() + to.slice(1) : to;

  const walk = (text: string): string => {
    const core = text.trim();
    if (!/[a-z]{2}/i.test(core)) return text;
    const at = text.indexOf(core);
    const wrap = (s: string) => text.slice(0, at) + s + text.slice(at + core.length);
    const exact = dict[core] ?? lower.get(core.toLowerCase());
    if (exact !== undefined) return wrap(fit(core, exact));
    // 'Belum absen 3', '4 hari ini': angka hitungan di tepi kalimat yang sudah dikenal
    const count = core.match(/^(\d+ )?(.*?)( \d+)?$/);
    if (count && (count[1] || count[3]) && (count[3] || count[2].includes(' '))) {
      const word = dict[count[2]];
      if (word) return wrap((count[1] || '') + word + (count[3] || ''));
    }
    for (const p of patterns) {
      const m = core.match(p.re);
      if (m) return wrap(fit(core, p.to.replace(/\{(\d)\}/g, (_, n) => walk(m[p.order.indexOf(n) + 1] ?? ''))));
    }
    if (/\([^()]+\)/.test(core)) {
      return wrap(core.split(/(\([^()]+\))/).map((x) => (/^\([^()]+\)$/.test(x) ? '(' + walk(x.slice(1, -1)) + ')' : walk(x))).join(''));
    }
    const lead = core.match(/^(\d+ )(\D+)$/);
    if (lead && dict[lead[2]]) return wrap(lead[1] + dict[lead[2]]);
    const parts = core.match(/[^.!?\n]+[.!?]*\s*|[.!?\s]+/g) || [];
    if (parts.length > 1) return wrap(parts.map(walk).join(''));
    if (/[.!?:]$/.test(core)) return wrap(walk(core.slice(0, -1)) + core.slice(-1));
    if (core.includes(', ')) return wrap(core.split(', ').map(walk).join(', '));
    return wrap(core.replace(DATE, (_, d, m1, m2, y) => (d || '') + MONTHS[m1 || m2] + (y || '')));
  };

  const cache = new Map<string, string>();
  return (text: string): string => {
    let out = cache.get(text);
    if (out === undefined) {
      out = walk(text)
        .replace(ONE, (_, pre, w) => pre + '1 ' + single(w))
        .replace(/(\d),(\d+)(?=%| (?:hour|day|point))/g, '$1.$2');
      if (cache.size > 5000) cache.clear(); // jam yang berdetak terus menambah teks baru
      cache.set(text, out);
    }
    return out;
  };
}
