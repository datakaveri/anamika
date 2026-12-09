// Verifies safeReturnTo() origin allowlisting for the browser SSO return target.
//
// The /sso/callback route hands Spider a live access token in the URL fragment,
// so the return target is a credential-bearing redirect. These checks exist to
// stop a refactor from silently reintroducing prefix matching, which would admit
// https://spider.p3dx.iudx.org.in.attacker.com.
//
// Run: npm run test:sso-return
//
// p3dx.routes.js reads its SSO config into module-level consts at import time and
// does not load dotenv (only server.js does), so each config below is exercised by
// setting process.env and re-importing with a cache-busting query string.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOD = pathToFileURL(path.join(HERE, 'src/routes/p3dx.routes.js')).href;
const DEFAULT_URL = 'https://spider.p3dx.iudx.org.in/';

let failures = 0;

function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}`);
  if (!ok) {
    console.log(`        got:      ${actual}`);
    console.log(`        expected: ${expected}`);
  }
}

async function load(cfg, allowedOrigins) {
  process.env.SSO_RETURN_URL = DEFAULT_URL;
  process.env.SSO_RETURN_ALLOWED_ORIGINS = allowedOrigins;
  const { safeReturnTo } = await import(`${MOD}?cfg=${cfg}`);
  return safeReturnTo;
}

// ── Dev deployment: a local Spider dev server is explicitly allowlisted ───────
console.log('\nDEV  (SSO_RETURN_ALLOWED_ORIGINS=http://localhost:5173)\n');
const dev = await load('dev', 'http://localhost:5173');

check('no return_to -> default', dev(undefined), DEFAULT_URL);
check('empty return_to -> default', dev(''), DEFAULT_URL);
check('default origin, root', dev(DEFAULT_URL), DEFAULT_URL);
check('default origin, path+query preserved',
  dev('https://spider.p3dx.iudx.org.in/app?x=1'), 'https://spider.p3dx.iudx.org.in/app?x=1');
check('allowlisted localhost:5173', dev('http://localhost:5173/'), 'http://localhost:5173/');
check('allowlisted localhost:5173 with path',
  dev('http://localhost:5173/callback'), 'http://localhost:5173/callback');

console.log('\n  -- attacks / near-misses: all must fall back to the default --\n');
check('PREFIX ATTACK   ...iudx.org.in.attacker.com',
  dev('https://spider.p3dx.iudx.org.in.attacker.com/'), DEFAULT_URL);
check('USERINFO ATTACK ...iudx.org.in@attacker.com',
  dev('https://spider.p3dx.iudx.org.in@attacker.com/'), DEFAULT_URL);
check('SUBDOMAIN       evil.spider.p3dx.iudx.org.in',
  dev('https://evil.spider.p3dx.iudx.org.in/'), DEFAULT_URL);
check('scheme downgrade  http:// on the prod host',
  dev('http://spider.p3dx.iudx.org.in/'), DEFAULT_URL);
check('scheme mismatch   https:// on the dev entry',
  dev('https://localhost:5173/'), DEFAULT_URL);
check('port mismatch     localhost:5174', dev('http://localhost:5174/'), DEFAULT_URL);
check('no port           localhost', dev('http://localhost/'), DEFAULT_URL);
check('opaque origin     javascript:', dev('javascript:alert(1)'), DEFAULT_URL);
check('opaque origin     data:', dev('data:text/html,<script>1</script>'), DEFAULT_URL);
check('unparseable       "not a url"', dev('not a url'), DEFAULT_URL);
check('protocol-relative //evil.com', dev('//evil.com'), DEFAULT_URL);

// ── Production deployment: no extra origins configured ───────────────────────
console.log('\nPROD (SSO_RETURN_ALLOWED_ORIGINS unset)\n');
const prod = await load('prod', '');

check('default origin still works', prod(DEFAULT_URL), DEFAULT_URL);
check('localhost:5173 REJECTED in prod', prod('http://localhost:5173/'), DEFAULT_URL);
check('prefix attack still rejected',
  prod('https://spider.p3dx.iudx.org.in.attacker.com/'), DEFAULT_URL);

// ── Malformed allowlist entries must not widen the allowlist ─────────────────
console.log('\nMALFORMED CONFIG (SSO_RETURN_ALLOWED_ORIGINS="javascript:x, , not-a-url")\n');
const bad = await load('bad', 'javascript:x, , not-a-url');

check('opaque entry does not admit other opaque URLs', bad('data:text/html,x'), DEFAULT_URL);
check('opaque entry does not admit javascript:', bad('javascript:alert(1)'), DEFAULT_URL);
check('default origin unaffected by bad entries', bad(DEFAULT_URL), DEFAULT_URL);

console.log(failures === 0 ? '\nAll checks passed.\n' : `\n${failures} CHECK(S) FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
