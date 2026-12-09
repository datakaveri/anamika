/**
 * History Records Check
 * Lists run-history / agent-history / chat-history records stored in immuDB.
 *
 * Usage:
 *   node check-history.js            # counts + latest 5 of each type
 *   node check-history.js --all      # dump every record in full
 */

import 'dotenv/config';

import pkg from 'immudb-node';

const ImmudbClient = pkg.default;

const DUMP_ALL = process.argv.includes('--all');
const PREFIXES = ['run-history:', 'agent-history:', 'chat-history:'];

async function scanAllByPrefix(client, prefix) {
  const results = [];
  let seekkey;

  for (;;) {
    const page = await client.scan({
      prefix,
      seekkey,
      limit: 1000,
    });

    const entries = page?.entriesList || [];
    if (entries.length === 0) {
      break;
    }

    results.push(...entries);

    const lastKey = entries[entries.length - 1]?.key;
    if (!lastKey || lastKey === seekkey) {
      break;
    }

    seekkey = lastKey + '\u0000';
  }

  return results;
}

async function main() {
  const password = process.env.IMMUDB_PASSWORD;
  if (!password) {
    throw new Error('IMMUDB_PASSWORD is required. Set it in your local .env');
  }

  const client = new ImmudbClient({
    host: process.env.IMMUDB_HOST || '127.0.0.1',
    port: parseInt(process.env.IMMUDB_PORT || 3322),
  });

  await client.login({
    user: process.env.IMMUDB_USER || 'anon_backend',
    password,
  });

  await client.useDatabase({
    databasename: process.env.IMMUDB_DATABASE || 'anon_audit',
  });

  for (const prefix of PREFIXES) {
    const type = prefix.replace(/:$/, '');
    const all = await scanAllByPrefix(client, prefix);

    // Each record is written under several keys (primary, user:, session:, time:).
    // Only the primary `<type>:<uuid>` keys count as distinct records.
    const primary = all.filter(e =>
      new RegExp(`^${type}:[a-f0-9-]{36}$`).test(e.key)
    );

    console.log(`\n=== ${type} — ${primary.length} record(s) ===`);

    const toShow = DUMP_ALL ? primary : primary.slice(-5);
    for (const entry of toShow) {
      let parsed;
      try {
        parsed = JSON.parse(entry.value.toString());
      } catch {
        parsed = entry.value.toString();
      }
      console.log(JSON.stringify(parsed, null, 2));
    }

    if (!DUMP_ALL && primary.length > 5) {
      console.log(`... (${primary.length - 5} older records hidden — rerun with --all)`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Error:', err.message);
    process.exit(1);
  });
