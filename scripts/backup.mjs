// Automatic backup of the Node edition (run by cron / a scheduler), e.g.:
//   node scripts/backup.mjs                       -> ./backups, keeps the newest 14 files
//   node scripts/backup.mjs /var/backups/simcamp 30
// Uses the same database settings as the server (DB_NAME, DB_USER, ...; the .env file next to app.cjs
// is read when present). The file can be restored from the superadmin panel.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Relative to the app, not to the folder cron happens to start in.
const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'backups');
const keep = Math.max(1, parseInt(process.argv[3], 10) || 14);

const { store, adapterName } = await import('../db/index.js');
const { sqliteFile } = await import('../db/sqlStore.js');
// Cron does not see the variables set in cPanel's Node.js page: never "back up" a database nobody uses.
if (adapterName === 'sqlite' && !fs.existsSync(sqliteFile())) {
    console.error(`No database found at ${sqliteFile()}. If the app uses MySQL, put DB_NAME, DB_USER and DB_PASSWORD in the .env file next to app.cjs.`);
    process.exit(1);
}
const { buildBackup, allCampIds } = await import('../lib/backup.js');

fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const backup = await buildBackup(store, await allCampIds(store), { includeSettings: true });
const file = path.join(dir, `sim-camp-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
fs.writeFileSync(file + '.tmp', JSON.stringify(backup), { mode: 0o600 });
fs.renameSync(file + '.tmp', file);

// Rotation: only the newest `keep` backups stay.
const all = fs.readdirSync(dir).filter(f => /^sim-camp-backup-.*\.json$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(dir, old));

console.log(`Backup written: ${file} (${backup.camps.length} camps, ${Object.keys(backup.media).length} images)`);
process.exit(0); // database watchers / connections would keep the process alive
