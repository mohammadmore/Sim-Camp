// Superadmin / organizer tools that are not about one camp: the list of people (referees who come back every
// time), the backup files on the server, and the way back in when the superadmin password is forgotten.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { isPlainObject } from '../lib/campLogic.js';
import { str } from '../lib/features.js';
import { hashPassword } from '../lib/auth.js';
import { writeBackup } from '../lib/backup.js';

const PEOPLE_MAX = 1000;
const BACKUP_NAME = /^sim-camp-backup-[0-9A-Za-z-]+\.json$/;

export function registerAdminRoutes(app, ctx) {
    const { route, HttpError, requireId, requireAdmin, requireSuperadmin, assertCampAccess, loadCampOr404, getSetting, setSetting, requireNewPassword, repo, store, ROLES } = ctx;

    // -----------------------------------------------------------------------
    // People: names, usernames, pictures and passwords kept once and used in every camp
    // -----------------------------------------------------------------------
    const allPeople = async () => { const l = await getSetting('people'); return Array.isArray(l) ? l : []; };
    const ownerOf = admin => (admin.super ? null : admin.orgId);
    ctx.peopleFor = async admin => (await allPeople()).filter(p => (p.ownerId || null) === ownerOf(admin));
    const view = p => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, username: p.username, role: p.role, profilePic: p.profilePic || '', phone: p.phone || '' });
    const answer = async (res, admin, extra = {}) => res.json({ success: true, people: (await ctx.peopleFor(admin)).map(view).sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa')), ...extra });

    app.get('/superadmin/people', route(async (req, res) => answer(res, await requireAdmin(req))));

    let saving = Promise.resolve(); // one change at a time
    app.post('/superadmin/people', route(async (req, res) => {
        const admin = await requireAdmin(req), b = req.body || {}, owner = ownerOf(admin);
        const run = saving.catch(() => {}).then(async () => {
            let list = await allPeople();
            const mine = list.filter(p => (p.ownerId || null) === owner);
            if (b.op === 'delete') {
                await setSetting('people', list.filter(p => !(p.id === b.id && mine.includes(p))));
                return {};
            }
            if (b.op === 'import') { // the users of an existing camp
                const camp = await loadCampOr404(requireId(b.campId, 'شناسه مسابقه'));
                assertCampAccess(admin, camp);
                const have = new Set(mine.map(p => p.username));
                const added = camp.users.filter(u => u.username && u.password && !have.has(u.username)).slice(0, PEOPLE_MAX - mine.length).map(u => ({
                    id: 'pr_' + crypto.randomBytes(5).toString('hex'), ownerId: owner, firstName: u.firstName || '', lastName: u.lastName || '',
                    username: u.username, password: u.password, role: ROLES.includes(u.role) ? u.role : 'referee', profilePic: u.profilePic || '', phone: ''
                }));
                if (added.length) await setSetting('people', [...list, ...added]);
                return { added: added.length };
            }
            if (b.op !== 'save' || !isPlainObject(b.person)) throw new HttpError(400, 'عملیات نامعتبر است.');
            const x = b.person, prev = mine.find(p => p.id === x.id);
            const username = str(x.username, 100);
            if (!username) throw new HttpError(400, 'نام کاربری را بنویسید.');
            if (mine.some(p => p.username === username && p !== prev)) throw new HttpError(409, `نام کاربری «${username}» تکراری است.`);
            if (!prev && mine.length >= PEOPLE_MAX) throw new HttpError(409, 'فهرست افراد پر شده است.');
            let password = prev && prev.password;
            if (typeof x.password === 'string' && x.password !== '') password = await hashPassword(requireNewPassword(x.password, username));
            if (!password) throw new HttpError(400, 'برای این فرد رمز عبور بنویسید.');
            const person = {
                id: prev ? prev.id : 'pr_' + crypto.randomBytes(5).toString('hex'), ownerId: owner, firstName: str(x.firstName, 100), lastName: str(x.lastName, 100), username, password,
                role: ROLES.includes(x.role) ? x.role : 'referee', phone: str(x.phone, 40),
                profilePic: typeof x.profilePic === 'string' && x.profilePic.length <= 700_000 ? await repo.externalize(x.profilePic) : (prev ? prev.profilePic : '')
            };
            list = prev ? list.map(p => (p === prev ? person : p)) : [...list, person];
            await setSetting('people', list);
            return {};
        });
        saving = run;
        await answer(res, admin, await run);
    }));

    // -----------------------------------------------------------------------
    // Backup files on the server (written every night by the app itself)
    // -----------------------------------------------------------------------
    const files = () => {
        try {
            return fs.readdirSync(ctx.backupDir).filter(f => BACKUP_NAME.test(f))
                .map(name => { const s = fs.statSync(path.join(ctx.backupDir, name)); return { name, at: s.mtimeMs, size: s.size }; }).sort((a, b) => b.at - a.at);
        } catch (e) { return []; }
    };
    ctx.lastBackupAt = () => (files()[0] || { at: 0 }).at;
    const fileOf = name => {
        if (!files().some(f => f.name === name)) throw new HttpError(404, 'فایل پشتیبان پیدا نشد.');
        return path.join(ctx.backupDir, name);
    };
    const readFile = async name => {
        try { return JSON.parse(await fs.promises.readFile(fileOf(name), 'utf8')); }
        catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(422, 'این فایل پشتیبان خراب است.'); }
    };
    app.get('/superadmin/backups', route(async (req, res) => {
        await requireSuperadmin(req);
        res.json({ success: true, files: files(), auto: process.env.AUTO_BACKUP !== '0' });
    }));
    app.post('/superadmin/backups', route(async (req, res) => {
        await requireSuperadmin(req);
        const b = req.body || {};
        if (b.op === 'now') {
            const r = await writeBackup(store, ctx.backupDir, ctx.envInt('AUTO_BACKUP_KEEP', 14));
            return res.json({ success: true, camps: r.camps, files: files() });
        }
        const data = await readFile(String(b.name || ''));
        const camps = Array.isArray(data.camps) ? data.camps.filter(isPlainObject) : [];
        if (b.op === 'list') return res.json({ success: true, camps: camps.map(c => ({ id: c.id, title: c.title || '', orgName: c.orgName || '', deleted: !!c.deletedAt, teams: (c.teams || []).length })) });
        if (b.op !== 'restore') throw new HttpError(400, 'عملیات نامعتبر است.');
        const ids = new Set(Array.isArray(b.ids) ? b.ids : []);
        const chosen = camps.filter(c => ids.has(c.id));
        if (!chosen.length) throw new HttpError(400, 'دست‌کم یک مسابقه را انتخاب کنید.');
        res.json({ success: true, ...await ctx.importBackup({ ...data, camps: chosen }, { super: true }) });
    }));
    app.get('/superadmin/backups/:name', route(async (req, res) => {
        await requireSuperadmin(req);
        const file = fileOf(req.params.name);
        res.setHeader('Content-Disposition', `attachment; filename="${req.params.name}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.type('application/json');
        fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }));

    // -----------------------------------------------------------------------
    // Forgotten superadmin password: whoever can put a file next to the app (cPanel File Manager) owns it.
    // reset-password.txt with the new password in its first line; it is read once and deleted.
    // -----------------------------------------------------------------------
    const resetFile = path.join(ctx.appDir, 'reset-password.txt');
    ctx.checkPasswordFile = async () => {
        let text;
        try {
            if (fs.statSync(resetFile).size > 2000) return 'فایل reset-password.txt باید فقط رمز تازه را داشته باشد.';
            text = fs.readFileSync(resetFile, 'utf8');
        } catch (e) { return null; } // the usual case: no such file
        const password = (text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '').trim();
        if (password.length < 6) return 'رمز داخل فایل reset-password.txt باید دست‌کم ۶ کاراکتر باشد.';
        try { fs.rmSync(resetFile); } catch (e) {
            // Never leave a readable password behind as a second key.
            if (fs.existsSync(resetFile)) return 'فایل reset-password.txt خوانده شد ولی پاک نمی‌شود. دسترسی (Permission) پوشه برنامه را بررسی کنید.';
            return null; // another process of the app was faster
        }
        await ctx.setSuperadminPassword(password);
        console.log('[security] superadmin password set from reset-password.txt; two-step sign-in turned off');
        return null;
    };
}
