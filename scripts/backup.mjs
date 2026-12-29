// A backup now, or from cron to a folder of your choice (the running app also writes one to ./backups every night):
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
const { writeBackup } = await import('../lib/backup.js');
const done = await writeBackup(store, dir, keep);
console.log(`Backup written: ${done.file} (${done.camps} camps, ${done.images} images)`);
process.exit(0); // database watchers / connections would keep the process alive
