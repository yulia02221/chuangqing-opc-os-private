import postgres from 'postgres';
const sql = postgres('postgres://paperclip:paperclip@127.0.0.1:54329/paperclip', { max: 1 });
const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name ILIKE '%run%'`;
console.log(tables.map(t=>t.table_name).join(', '));
await sql.end();
