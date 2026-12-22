require('./env');
const { Pool } = require('pg');
module.exports = new Pool({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false }, max: 5 });
