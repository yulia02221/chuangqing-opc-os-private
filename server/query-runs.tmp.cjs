const { Client } = require('C:/Users/Lenovo/AppData/Local/opc-os-dev/deps/node_modules/pg');
(async () => {
  const c = new Client({ connectionString: 'postgres://paperclip:paperclip@127.0.0.1:54330/paperclip' });
  await c.connect();
  const cols = await c.query("SELECT column_name FROM information_schema.columns WHERE table_name='agents' AND column_name ILIKE '%instruct%' OR table_name='agents' AND column_name ILIKE '%name%' OR table_name='agents' AND column_name ILIKE '%adapter%'");
  console.log('cols:', cols.rows.map(r=>r.column_name).join(', '));
  const r = await c.query("SELECT * FROM agents WHERE id='d5679a57-e83a-4dfb-be10-ef82a48e43ed'");
  for (const k of Object.keys(r.rows[0]||{})) {
    const v = r.rows[0][k];
    if (/instruct|name|adapter|identity/i.test(k)) console.log(k, '=', JSON.stringify(v).slice(0,1200));
  }
  await c.end();
})().catch(e => { console.error(e.message); process.exit(1); });
