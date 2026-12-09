// Probe role gating for a single account.
// Usage: node test-roles.mjs <username> <password>
// Optional: BASE_URL (default http://localhost:3001), DP_ROLE (data-provider role name)

const BASE_URL = process.env.BASE_URL || 'http://localhost:3001';
const DP_ROLE = process.env.DP_ROLE || 'provider'; // flip to 'org_admin' if Karun says so

const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: node test-roles.mjs <username> <password>');
  process.exit(1);
}

const decodeRoles = (jwt) => {
  const p = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
  return p.realm_access?.roles || [];
};

const call = async (method, path, token, body) => {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return res.status;
};

const gate = (status) => (status === 403 ? 'DENIED (403)' : `ALLOWED (${status})`);
const check = (cond, status) => {
  const allowed = status !== 403;
  return allowed === cond ? '✅ correct' : '❌ WRONG';
};

const run = async () => {
  // 1. Login (ROPC)
  const loginRes = await fetch(`${BASE_URL}/p3dx/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const login = await loginRes.json();
  if (!login.access_token) {
    console.error('Login failed:', login);
    process.exit(1);
  }
  const token = login.access_token;
  const roles = decodeRoles(token);

  const hasConsumer = roles.includes('consumer');
  const hasDataProvider = roles.includes(DP_ROLE);
  const hasAdmin = roles.includes('cos_admin');

  console.log(`\nAccount: ${username}`);
  console.log(`Roles:   ${roles.join(', ')}`);
  console.log(`  consumer=${hasConsumer}  ${DP_ROLE}=${hasDataProvider}  cos_admin=${hasAdmin}\n`);

  // 2. Probe each gate
  const meStatus = await call('GET', '/p3dx/me', token);
  console.log(`GET  /me                 → ${gate(meStatus).padEnd(16)} ${check(hasConsumer || hasAdmin, meStatus)}`);

  const policyStatus = await call('POST', '/p3dx/policy', token, {}); // empty body: gate runs before any real work
  console.log(`POST /policy             → ${gate(policyStatus).padEnd(16)} ${check(hasConsumer && hasDataProvider, policyStatus)}  (data-provider gate)`);

  const adminStatus = await call('GET', '/p3dx/admin/role-requests', token);
  console.log(`GET  /admin/role-requests→ ${gate(adminStatus).padEnd(16)} ${check(hasAdmin, adminStatus)}  (admin gate)\n`);
};

run().catch((e) => { console.error(e); process.exit(1); });
