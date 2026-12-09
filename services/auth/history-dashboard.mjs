/**
 * P3DX History Dashboard
 * Localhost-only web page showing run/agent/chat history from immuDB, auto-refreshing.
 *
 * Usage:  node history-dashboard.mjs     (then open http://localhost:8090)
 */

import 'dotenv/config';
import express from 'express';
import pkg from 'immudb-node';

const ImmudbClient = pkg.default;

const PORT = 8090;
const TYPES = ['run-history', 'agent-history', 'chat-history'];

let client = null;

async function connect() {
  const c = new ImmudbClient({
    host: process.env.IMMUDB_HOST || '127.0.0.1',
    port: parseInt(process.env.IMMUDB_PORT || 3322),
  });
  await c.login({
    user: process.env.IMMUDB_USER || 'anon_backend',
    password: process.env.IMMUDB_PASSWORD,
  });
  await c.useDatabase({
    databasename: process.env.IMMUDB_DATABASE || 'anon_audit_clean',
  });
  return c;
}

async function scanAllByPrefix(c, prefix) {
  const results = [];
  let seekkey;
  for (;;) {
    const page = await c.scan({ prefix, seekkey, limit: 1000 });
    const entries = page?.entriesList || [];
    if (entries.length === 0) break;
    results.push(...entries);
    const lastKey = entries[entries.length - 1]?.key;
    if (!lastKey || lastKey === seekkey) break;
    seekkey = lastKey + '\u0000';
  }
  return results;
}

async function fetchAll() {
  if (!client) client = await connect();
  const out = {};
  for (const type of TYPES) {
    const all = await scanAllByPrefix(client, `${type}:`);
    const primary = all.filter(e =>
      new RegExp(`^${type}:[a-f0-9-]{36}$`).test(e.key)
    );
    out[type] = primary.map(e => {
      try { return JSON.parse(e.value.toString()); }
      catch { return { raw: e.value.toString() }; }
    });
  }
  return out;
}

const app = express();

app.get('/api/history', async (req, res) => {
  try {
    res.json(await fetchAll());
  } catch (err) {
    client = null; // force reconnect next time (token expiry / immudb restart)
    res.status(500).json({ error: err.message });
  }
});

app.get('/', (req, res) => {
  res.type('html').send(PAGE);
});

const PAGE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>P3DX History Dashboard</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, sans-serif; margin: 24px; background: Canvas; color: CanvasText; }
  h1 { font-size: 20px; }
  h2 { font-size: 16px; margin-top: 28px; }
  .meta { color: gray; font-size: 12px; margin-bottom: 12px; }
  table { border-collapse: collapse; width: 100%; font-size: 13px; }
  th, td { border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: color-mix(in srgb, CanvasText 8%, transparent); }
  tr.new td { animation: flash 2s ease-out; }
  @keyframes flash { from { background: rgba(50, 180, 90, .35); } to { background: transparent; } }
  details summary { cursor: pointer; color: gray; }
  pre { margin: 6px 0 0; white-space: pre-wrap; word-break: break-all; font-size: 12px; }
  .count { color: gray; font-weight: normal; }
  .err { color: #c0392b; }
</style>
</head>
<body>
<h1>P3DX History Dashboard</h1>
<div class="meta">Auto-refreshes every 5s — <span id="status">loading…</span></div>
<div id="root"></div>
<script>
const seen = new Set();
let firstLoad = true;

function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function renderTable(type, rows) {
  if (!rows.length) return '<h2>' + type + ' <span class="count">(0)</span></h2><p class="meta">no records</p>';
  const cols = ['id', 'username', 'session_id', 'status', 'role', 'message', 'dataset_name', 'model_used', 'created_at', 'started_at', 'completed_at']
    .filter(c => rows.some(r => r[c] !== undefined));
  const sortKey = r => r.created_at || r.completed_at || r.started_at || '';
  rows = [...rows].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  let h = '<h2>' + type + ' <span class="count">(' + rows.length + ')</span></h2><table><tr>'
    + cols.map(c => '<th>' + c + '</th>').join('') + '<th>full</th></tr>';
  for (const r of rows) {
    const isNew = !firstLoad && r.id && !seen.has(type + r.id);
    if (r.id) seen.add(type + r.id);
    h += '<tr' + (isNew ? ' class="new"' : '') + '>'
      + cols.map(c => '<td>' + cell(r[c]) + '</td>').join('')
      + '<td><details><summary>json</summary><pre>' + JSON.stringify(r, null, 2)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</pre></details></td></tr>';
  }
  return h + '</table>';
}

async function refresh() {
  try {
    const res = await fetch('/api/history');
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    document.getElementById('root').innerHTML =
      Object.entries(data).map(([t, rows]) => renderTable(t, rows)).join('');
    document.getElementById('status').textContent = 'last updated ' + new Date().toLocaleTimeString();
    firstLoad = false;
  } catch (e) {
    document.getElementById('status').innerHTML = '<span class="err">error: ' + e.message + '</span>';
  }
}

refresh();
setInterval(refresh, 5000);
</script>
</body>
</html>`;

app.listen(PORT, '127.0.0.1', () => {
  console.log(`history dashboard on http://127.0.0.1:${PORT}`);
});
