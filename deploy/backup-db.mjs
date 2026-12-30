// Saves a checked dump of the Wohnly database.
//   node --env-file=apps/api/.env deploy/backup-db.mjs            before a deploy
//   node --env-file=apps/api/.env deploy/backup-db.mjs nightly    from cron
import { mkdirSync, chmodSync, renameSync, statSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Newest dumps to keep of each kind. A run of deploys can't push out nightly ones.
const KEEP = { 'before-deploy': 10, nightly: 30 };
const kind = process.argv[2] ?? 'before-deploy';
if (!Object.hasOwn(KEEP, kind)) throw new Error(`Unknown backup kind: ${kind}`);

const url = new URL(process.env.DATABASE_URL);
const directory = process.env.BACKUP_DIR ?? '/var/backups/wohnly';
mkdirSync(directory, { recursive: true, mode: 0o700 });
const file = `${directory}/${kind}-${new Date().toISOString().replaceAll(':', '-')}.dump`;
// Until it has passed the checks, a dump has a name that nothing else picks up.
const partial = `${file}.partial`;

function run(command, args, problem) {
  const result = spawnSync(command, args, {
    env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(problem);
  return result.stdout;
}

try {
  run('pg_dump', ['--format=custom', '--file', partial], 'Database backup failed');
  chmodSync(partial, 0o600);
  if (statSync(partial).size === 0) throw new Error('Database backup is empty');
  // Reading the table of contents fails on a cut-off or damaged dump.
  if (!run('pg_restore', ['--list', partial], 'Database backup is unreadable').includes('TABLE DATA'))
    throw new Error('Database backup has no table data');
  renameSync(partial, file);
} catch (error) {
  rmSync(partial, { force: true });
  throw error;
}
console.log('Database backup saved:', file);

// The names sort by time, so drop the oldest of this kind.
const dumps = readdirSync(directory)
  .filter((name) => name.startsWith(`${kind}-`) && name.endsWith('.dump'))
  .sort();
for (const name of dumps.slice(0, -KEEP[kind])) {
  rmSync(`${directory}/${name}`);
  console.log('Removed old database backup:', name);
}
