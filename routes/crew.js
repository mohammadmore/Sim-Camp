// The people of a camp at work: who is connected, messages, personal sign-in links, points for
// several teams at once, approval of marks, the turn plan and the readiness check.
import {
    isPlainObject, num, round2, recomputeTeamScore, publicUser, displayName, MAX_SCORE
} from '../lib/campLogic.js';
import { effectiveDisplay, effectiveFeatures, str } from '../lib/features.js';
import {
    MESSAGES_KEPT, TO_MANAGERS, canSeeMessage, messageFor, newMessage, pendingMarks, decideMark, cleanTurns, rotationTurns, readiness
} from '../lib/crew.js';

const ONLINE_MS = 75000;      // a panel reports every 25 s
const PRESENCE_FLUSH_MS = 15000;

export function registerCrewRoutes(app, ctx) {
    const {
        route, HttpError, requireId, mutateCamp, loadCampOr404, requireCampUser, requireAdmin, assertCampAccess, adminMutate,
        MANAGER_ROLES, findCampUser, fingerprint, hmac, getSetting, setSetting, publicState, isLocked
    } = ctx;
    const campId = req => requireId(req.query.id, 'شناسه مسابقه');

    // -----------------------------------------------------------------------
    // Presence: which referee is connected. Every process of the app keeps what it heard itself and
    // shares it through one small setting per camp (never through the camp, which would refresh all screens).
    // -----------------------------------------------------------------------
    const heard = new Map(); // campId -> Map(username -> { at, battery, queued })
    const flushedAt = new Map();
    const boardKey = '#board:' + process.pid;
    const newest = (a, b) => {
        const out = { ...a };
        for (const [k, v] of Object.entries(b)) if (!out[k] || out[k].at < v.at) out[k] = v;
        return out;
    };
    async function readPresence(id) {
        const stored = await getSetting('presence:' + id);
        const all = newest(isPlainObject(stored) ? stored : {}, Object.fromEntries(heard.get(id) || []));
        const boards = ctx.boardsOpen(id);
        if (boards) all[boardKey] = { at: Date.now(), n: boards }; else delete all[boardKey];
        return all;
    }
    async function flushPresence(id) {
        if (Date.now() - (flushedAt.get(id) || 0) < PRESENCE_FLUSH_MS) return;
        flushedAt.set(id, Date.now());
        const all = await readPresence(id), old = Date.now() - 30 * 86400000;
        for (const [k, v] of Object.entries(all)) if (v.at < old || (k[0] === '#' && v.at < Date.now() - 120000)) delete all[k];
        await setSetting('presence:' + id, all);
    }
    const hear = (id, key, info) => {
        if (!heard.has(id)) heard.set(id, new Map());
        heard.get(id).set(key, { at: Date.now(), ...info });
    };
    // A board without anyone signed in is still reported.
    setInterval(() => { for (const [id] of ctx.openBoards()) flushPresence(id).catch(() => {}); }, 30000).unref();
    const boardsOf = all => Object.entries(all).filter(([k, v]) => k[0] === '#' && Date.now() - v.at < 90000).reduce((n, [, v]) => n + (v.n || 0), 0);

    app.post('/api/ping', route(async (req, res) => {
        const id = campId(req), b = req.body || {};
        const user = requireCampUser(req, await loadCampOr404(id));
        const battery = Math.round(num(b.battery)), queued = Math.round(num(b.queued));
        hear(id, user.username, { battery: battery > 0 && battery <= 100 ? battery : null, queued: Math.min(999, Math.max(0, queued)) });
        flushPresence(id).catch(e => console.error('[presence]', e.message));
        res.json({ success: true, now: Date.now() });
    }));

    app.get('/api/presence', route(async (req, res) => {
        const id = campId(req), camp = await loadCampOr404(id);
        requireCampUser(req, camp, MANAGER_ROLES);
        const all = await readPresence(id), now = Date.now();
        const row = u => {
            const p = all[u.username];
            return { username: u.username, name: displayName(u), role: u.role, profilePic: u.profilePic || '', at: p ? p.at : null, online: !!p && now - p.at < ONLINE_MS, battery: p ? p.battery : null, queued: p ? p.queued || 0 : 0 };
        };
        const admin = findCampUser(camp, 'admin');
        const users = camp.users.map(row);
        if (admin && !camp.users.some(u => u.username === 'admin')) users.unshift(row(admin.user));
        res.json({ success: true, now, users, boards: boardsOf(all) });
    }));

    // -----------------------------------------------------------------------
    // Messages between managers and referees
    // -----------------------------------------------------------------------
    app.get('/api/messages', route(async (req, res) => {
        const camp = await loadCampOr404(campId(req));
        const user = requireCampUser(req, camp);
        res.json({ success: true, messages: camp.messages.filter(m => canSeeMessage(m, user)).map(m => messageFor(m, user)) });
    }));

    app.post('/api/messages', route(async (req, res) => {
        const id = campId(req), b = req.body || {};
        const text = str(b.text, 300);
        const { list } = await mutateCamp(id, { allowLocked: true }, camp => {
            const user = requireCampUser(req, camp), manager = MANAGER_ROLES.includes(user.role);
            const done = (messages, extra = {}) => ({ list: messages.filter(m => canSeeMessage(m, user)).map(m => messageFor(m, user)), changes: { messages, ...extra } });
            const find = () => {
                const m = camp.messages.find(x => x.id === b.messageId);
                if (!m || !canSeeMessage(m, user)) throw new HttpError(404, 'پیام یافت نشد.');
                return m;
            };
            if (b.op === 'seen') {
                const ids = new Set(Array.isArray(b.ids) ? b.ids : []);
                let changed = false;
                for (const m of camp.messages) if (ids.has(m.id) && canSeeMessage(m, user)) { m.seen = { ...m.seen, [user.username]: Date.now() }; changed = true; }
                return changed ? done(camp.messages) : { list: null };
            }
            if (!text) throw new HttpError(400, 'متن پیام را بنویسید.');
            if (b.op === 'reply') {
                const m = find();
                if (m.replies.length >= 30) throw new HttpError(409, 'این گفتگو پر شده است؛ یک پیام تازه بفرستید.');
                m.replies = [...m.replies, { text, at: Date.now(), username: user.username, name: displayName(user), manager }];
                m.seen = { ...m.seen, [user.username]: Date.now() };
                return done(camp.messages);
            }
            if (b.op !== 'send') throw new HttpError(400, 'عملیات نامعتبر است.');
            let to = [TO_MANAGERS];
            if (manager) {
                if (!effectiveDisplay(camp.display).judgeMessages) throw new HttpError(409, '«پیام اپراتور به داورها» در تنظیمات نمایش خاموش است.');
                const known = new Set([...camp.users.map(u => u.username), 'admin']);
                to = (Array.isArray(b.to) ? b.to : []).filter(u => known.has(u)).slice(0, 200);
                if (Array.isArray(b.to) && b.to.length && !to.length) throw new HttpError(404, 'کاربر یافت نشد.');
            }
            const m = newMessage(user, text, to);
            // A message to everyone also stays on the strip of the referee screens until it is cleared.
            return done([...camp.messages, m].slice(-MESSAGES_KEPT), m.to ? {} : { judgeMessage: { text, at: m.at, by: displayName(user), id: m.id } });
        });
        res.json({ success: true, messages: list || undefined });
    }));

    // -----------------------------------------------------------------------
    // Personal sign-in links (QR cards): <user id>.<code>. A new password, a new username or "new cards for
    // everyone" (linkSalt) makes the old ones useless.
    // -----------------------------------------------------------------------
    const linkCode = (camp, username, secret) => hmac(`link|${camp.id}|${username}|${fingerprint(secret)}|${camp.linkSalt || ''}`).digest('base64url').slice(0, 24);
    ctx.userOfLink = (camp, link) => {
        const m = /^([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{24})$/.exec(link);
        if (!m) return null;
        const user = camp.users.find(u => u.id === m[1]);
        const found = user ? findCampUser(camp, user.username) : (m[1] === 'admin' ? findCampUser(camp, 'admin') : null);
        if (!found || !found.secret) return null;
        const want = linkCode(camp, found.user.username, found.secret);
        return ctx.safeEqual(want, m[2]) ? found : null;
    };
    const linksOf = (camp, roles) => {
        const users = camp.users.filter(u => roles.includes(u.role) && u.password);
        const list = users.map(u => ({ username: u.username, name: displayName(u), role: u.role, link: `${u.id}.${linkCode(camp, u.username, u.password)}` }));
        const admin = roles.includes('operator') && !camp.users.some(u => u.username === 'admin') && findCampUser(camp, 'admin');
        if (admin) list.unshift({ username: 'admin', name: displayName(admin.user), role: 'operator', link: `admin.${linkCode(camp, 'admin', admin.secret)}` });
        return list;
    };
    const below = role => (role === 'operator' ? ['head_referee', 'referee'] : ['referee']); // as with password resets
    const teamCards = camp => camp.teams.map(t => ({ id: t.id, name: t.name, color: t.color, pin: t.pin || '', members: t.members.map(m => ({ name: m.name, code: ctx.memberCode(camp, t, m.id) })) }));

    app.get('/api/links', route(async (req, res) => {
        const camp = await loadCampOr404(campId(req));
        const me = requireCampUser(req, camp, MANAGER_ROLES);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ success: true, title: camp.title, orgName: camp.orgName, logo: camp.logo || '', users: linksOf(camp, below(me.role)), teams: teamCards(camp) });
    }));
    const renewLinks = user => () => ({ changes: { linkSalt: ctx.newKey() }, noUndo: true, ...(user ? { audit: { user, action: 'links_renew', details: {} } } : {}) });
    app.post('/api/links/renew', route(async (req, res) => {
        await mutateCamp(campId(req), { allowLocked: true }, camp => renewLinks(requireCampUser(req, camp, ['operator']))());
        res.json({ success: true });
    }));
    app.get('/superadmin/camps/:id/links', route(async (req, res) => {
        const admin = await requireAdmin(req);
        const camp = await loadCampOr404(requireId(req.params.id));
        assertCampAccess(admin, camp);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ success: true, title: camp.title, orgName: camp.orgName, logo: camp.logo || '', users: linksOf(camp, ctx.ROLES), teams: teamCards(camp) });
    }));
    app.post('/superadmin/camps/:id/links/renew', route(async (req, res) => {
        const admin = await requireAdmin(req);
        await adminMutate(admin, requireId(req.params.id), { allowLocked: true }, 'links_renew', renewLinks(null));
        res.json({ success: true });
    }));

    // -----------------------------------------------------------------------
    // The same points for several teams at once
    // -----------------------------------------------------------------------
    app.post('/api/instant_bulk', route(async (req, res) => {
        const id = campId(req), b = req.body || {};
        const value = round2(Number(b.delta));
        if (!Number.isFinite(value) || value === 0 || Math.abs(value) > MAX_SCORE) throw new HttpError(400, 'مقدار امتیاز نامعتبر است.');
        const ids = new Set(Array.isArray(b.teamIds) ? b.teamIds : []);
        if (typeof b.clientId !== 'string' || !/^[A-Za-z0-9]{6,20}$/.test(b.clientId)) throw new HttpError(400, 'شناسه درخواست نامعتبر است.');
        const { camp } = await mutateCamp(id, {}, camp => {
            const user = requireCampUser(req, camp, MANAGER_ROLES);
            const teams = camp.teams.filter(t => ids.has(t.id));
            if (!teams.length) throw new HttpError(400, 'دست‌کم یک تیم را انتخاب کنید.');
            const logId = t => `log_b${b.clientId}_${camp.teams.indexOf(t)}`;
            if (camp.teams.some(t => t.scoreLogs.some(l => l && l.bulk === b.clientId))) return {}; // the same request again
            const now = Date.now();
            for (const t of teams) {
                t.scoreLogs.push({ id: logId(t), type: 'instant', value, timestamp: now, createdAt: Math.max(now, camp.frozen ? camp.frozen.at + 1 : 0), user: publicUser(user), tag: str(b.tag, 100), bulk: b.clientId });
                recomputeTeamScore(t);
            }
            return { changes: { teams: camp.teams }, audit: { user, action: 'score_bulk', details: { teams: teams.map(t => t.name), value } } };
        });
        res.json({ success: true, teams: publicState(camp, 'member').teams });
    }));

    // -----------------------------------------------------------------------
    // Approval of referees' stage marks
    // -----------------------------------------------------------------------
    app.post('/api/approve', route(async (req, res) => {
        const id = campId(req), b = req.body || {};
        const { camp, done } = await mutateCamp(id, {}, camp => {
            const user = requireCampUser(req, camp, MANAGER_ROLES);
            const waiting = pendingMarks(camp);
            const items = b.all ? waiting : (Array.isArray(b.items) ? b.items : []).slice(0, 2000).filter(isPlainObject);
            const approve = b.approve !== false, reason = str(b.reason, 200);
            const stage = sid => (camp.stages.find(s => s.id === sid) || {}).name || '', team = tid => (camp.teams.find(t => t.id === tid) || {}).name || '';
            const done = items.filter(x => {
                // The value the manager saw must still be the one that waits.
                const now = waiting.find(w => w.teamId === x.teamId && w.stageId === x.stageId && w.judgeKey === x.judgeKey);
                return now && (x.score === undefined || String(x.score) === String(now.score)) && decideMark(camp, x, approve, displayName(user));
            });
            if (!done.length) throw new HttpError(409, 'این نمره دیگر منتظر تأیید نیست.');
            const changes = { teams: camp.teams };
            if (!approve) {
                const notes = done.filter(x => camp.users.some(u => u.username === x.judgeKey))
                    .map(x => newMessage(user, `نمره شما برای «${team(x.teamId)}» در مرحله «${stage(x.stageId)}» تأیید نشد.` + (reason ? ` ${reason}` : ''), [x.judgeKey]));
                changes.messages = [...camp.messages, ...notes].slice(-MESSAGES_KEPT);
            }
            return { done: done.length, changes, audit: { user, action: approve ? 'mark_approve' : 'mark_reject', details: { teams: [...new Set(done.map(x => team(x.teamId)))], count: done.length } } };
        });
        res.json({ success: true, done, teams: publicState(camp, 'member').teams });
    }));

    // -----------------------------------------------------------------------
    // Turn plan
    // -----------------------------------------------------------------------
    app.post('/api/turns', route(async (req, res) => {
        const id = campId(req), b = req.body || {};
        if (b.op === 'plan') {
            const camp = await loadCampOr404(id);
            requireCampUser(req, camp, MANAGER_ROLES);
            const stageIds = camp.stages.map(s => s.id).filter(s => !Array.isArray(b.stageIds) || b.stageIds.includes(s));
            const teamIds = camp.teams.map(t => t.id).filter(t => !Array.isArray(b.teamIds) || b.teamIds.includes(t));
            const int = (v, min, max, name) => { const n = Math.round(Number(v)); if (!(n >= min && n <= max)) throw new HttpError(400, `${name} نامعتبر است.`); return n; };
            if (!stageIds.length || !teamIds.length) throw new HttpError(400, 'دست‌کم یک تیم و یک مرحله لازم است.');
            const turns = rotationTurns({
                teamIds, stageIds, startAt: int(b.startAt, 1, 1e14, 'زمان شروع'), durationMin: int(b.durationMin, 1, 1440, 'مدت هر نوبت'),
                gapMin: int(b.gapMin || 0, 0, 1440, 'فاصله نوبت‌ها'), groupSize: int(b.groupSize || 1, 1, 100, 'تعداد تیم در هر نوبت'), places: isPlainObject(b.places) ? b.places : {}
            });
            return res.json({ success: true, turns });
        }
        if (b.op !== 'save') throw new HttpError(400, 'عملیات نامعتبر است.');
        const { camp } = await mutateCamp(id, { allowLocked: true }, camp => {
            const user = requireCampUser(req, camp, MANAGER_ROLES);
            const turns = cleanTurns(b.turns, camp);
            return { changes: { turns }, audit: { user, action: 'turns', details: { count: turns.length } } };
        });
        res.json({ success: true, turns: camp.turns });
    }));

    // -----------------------------------------------------------------------
    // "Is everything ready?"
    // -----------------------------------------------------------------------
    async function check(camp, isAdmin) {
        const all = await readPresence(camp.id);
        return readiness(camp, { presence: all, boards: boardsOf(all), backupAt: isAdmin && ctx.lastBackupAt ? ctx.lastBackupAt() : undefined });
    }
    app.get('/api/ready', route(async (req, res) => {
        const camp = await loadCampOr404(campId(req));
        requireCampUser(req, camp, MANAGER_ROLES);
        res.json({ success: true, checks: await check(camp, false) });
    }));
    app.get('/superadmin/camps/:id/ready', route(async (req, res) => {
        const admin = await requireAdmin(req);
        const camp = await loadCampOr404(requireId(req.params.id));
        assertCampAccess(admin, camp);
        res.json({ success: true, checks: await check(camp, true) });
    }));

    // -----------------------------------------------------------------------
    // Public list of camps for the first page (only camps that asked for it)
    // -----------------------------------------------------------------------
    let listed = { until: 0, camps: [] };
    app.get('/api/public_camps', route(async (req, res) => {
        if (Date.now() > listed.until) {
            const all = await ctx.store.listCamps(['title', 'orgName', 'logo', 'features', 'archived', 'deletedAt', 'locked', 'createdAt', 'teams', 'registration']);
            listed = {
                until: Date.now() + 30000,
                camps: all.filter(c => !c.deletedAt && !c.archived && effectiveFeatures(c.features).listed)
                    .sort((a, b) => (isLocked(a) - isLocked(b)) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 24)
                    .map(c => ({ id: c.id, title: c.title || '', orgName: c.orgName || '', logo: c.logo || '', finished: isLocked(c), teams: (c.teams || []).length, register: effectiveFeatures(c.features).registration && !!(c.registration || {}).open }))
            };
        }
        res.setHeader('Cache-Control', 'public, max-age=30');
        res.json({ success: true, camps: listed.camps });
    }));
}
