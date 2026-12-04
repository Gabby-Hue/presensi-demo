/** Nama departemen untuk ditampilkan; data lama menulis "None" atau kosong. */
export function deptName(department?: string | null): string {
  const d = (department || '').trim();
  return !d || d.toLowerCase() === 'none' ? 'Tanpa departemen' : d;
}

/** Daftar tempelan (Excel atau ketikan), satu orang per baris: nama lalu email, dipisah tab, koma, atau titik koma. */
export function parseStaffList(text: string): { rows: Array<{ name: string; email: string }>; bad: string[] } {
  const rows: Array<{ name: string; email: string }> = [];
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const cells = line.split(/[\t,;]/).map((c) => c.trim()).filter(Boolean);
    const email = cells[cells.length - 1].toLowerCase();
    if (cells.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || seen.has(email)) {
      bad.push(line);
      continue;
    }
    seen.add(email);
    rows.push({ name: cells.slice(0, -1).join(', '), email });
  }
  return { rows, bad };
}
