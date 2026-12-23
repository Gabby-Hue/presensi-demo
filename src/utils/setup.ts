export type SetupKey = 'office' | 'department' | 'employee' | 'attendance';

/** Akun contoh trial (sandbox/seed.js). */
export const SAMPLE_EMAIL = '.sandbox.test';
// Titik kantor contoh trial (sandbox/seed.js)
const SAMPLE_OFFICE = [-7.2575, 112.7521];

/** Langkah awal yang sudah dikerjakan PT. Data contoh trial tidak dihitung. */
export const setupDone = (
  facts: { department: boolean; attendance: boolean },
  users: { role: string; email: string }[],
  offices: { latitude: number; longitude: number }[]
): Record<SetupKey, boolean> => ({
  office: offices.some((o) => o.latitude !== SAMPLE_OFFICE[0] || o.longitude !== SAMPLE_OFFICE[1]),
  department: facts.department,
  employee: users.some((u) => u.role === 'employee' && !u.email.endsWith(SAMPLE_EMAIL)),
  attendance: facts.attendance,
});
