// Backup files (files of the former PHP edition can be imported too): every camp with its scores inside the
// teams, the images it uses (base64) and, for a full backup, the system logo.
import fs from 'fs';
import path from 'path';
import { readCampForBackup, collectMediaNames } from './campRepo.js';

export const BACKUP_FORMAT = 'sim-camp-backup';

export async function buildBackup(store, ids, { includeSettings = false } = {}) {
    const camps = [];
    for (const id of ids) {
        const camp = await readCampForBackup(store, id);
        if (camp) camps.push(camp);
    }
    const settings = {};
    if (includeSettings) {
        const logo = await store.getSetting('systemLogo');
        if (logo) settings.systemLogo = logo;
        const people = await store.getSetting('people');
        if (Array.isArray(people) && people.length) settings.people = people;
    }
    const media = {};
    for (const name of collectMediaNames([camps, settings])) {
        const m = await store.getMedia(name);
        if (m) media[name] = Buffer.from(m.data).toString('base64');
    }
    return { format: BACKUP_FORMAT, version: 1, source: 'node', exportedAt: new Date().toISOString(), camps, settings, media };
}

export async function allCampIds(store) {
    return (await store.listCamps(['deletedAt'])).map(c => c.id);
}

const isBackupFile = f => /^sim-camp-backup-.*\.json$/.test(f);

/** Writes everything to a new file in dir and keeps only the newest `keep` files. */
export async function writeBackup(store, dir, keep) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const backup = await buildBackup(store, await allCampIds(store), { includeSettings: true });
    const file = path.join(dir, `sim-camp-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
    fs.writeFileSync(file + '.tmp', JSON.stringify(backup), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    const all = fs.readdirSync(dir).filter(isBackupFile).sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(dir, old));
    return { file, camps: backup.camps.length, images: Object.keys(backup.media).length };
}

const HOUR = 3600000;
/** Is it time for the automatic backup? At night (Tehran time) once a day; by day only when two nights were missed. */
export function backupDue(newest, now) {
    const age = now - newest, hour = new Date(now + 3.5 * HOUR).getUTCHours();
    return age > (hour >= 1 && hour < 7 ? 18 : 48) * HOUR;
}

/** The automatic backup of the running app, so the host needs no cron job. Returns the written file, or null. */
export async function autoBackup(store, dir, keep, now = Date.now()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const newest = Math.max(0, ...fs.readdirSync(dir).filter(isBackupFile).map(f => fs.statSync(path.join(dir, f)).mtimeMs));
    if (!backupDue(newest, now) || !(await allCampIds(store)).length) return null;
    // Only one process of the app does it; a lock left behind by a crash expires.
    const lock = path.join(dir, '.lock');
    try {
        if (now - fs.statSync(lock).mtimeMs > HOUR) fs.rmSync(lock, { force: true });
    } catch (e) { /* no lock */ }
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch (e) { return null; }
    try { return (await writeBackup(store, dir, keep)).file; } finally { fs.rmSync(lock, { force: true }); }
}
