const fs = require('fs');
const path = require('path');
for (const line of fs.readFileSync(path.join(__dirname, '..', '.env.sandbox'), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && m[2].trim() && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
// Pagar: sandbox tidak boleh pernah menyentuh project production.
if (`${process.env.SUPABASE_URL}${process.env.SUPABASE_DB_URL}`.includes('wjdexntvziblqcurcveb')) throw new Error('Ini project production, bukan sandbox.');
