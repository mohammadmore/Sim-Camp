import express from 'express';
import compression from 'compression';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

import { store as rawStore, adapterName, ConflictError, ExistsError, NotFoundError } from './db/index.js';
import { createCampRepo, TooLargeError, MEDIA_NAME_RE, MEDIA_TYPES, mediaNameFor, collectMediaNames, stableStringify } from './lib/campRepo.js';
import { BACKUP_FORMAT, buildBackup, allCampIds, autoBackup } from './lib/backup.js';
import { buildUndo, applyUndo, UNDO_KEEP } from './lib/undo.js';
import {
    DEFAULT_POSITIVE_TAGS, DEFAULT_NEGATIVE_TAGS, DEFAULT_FIELD_JUDGING_VALUES, DEFAULT_LADDER, OVERRIDE_KEY,
    isValidId, isPlainObject, parseMaybeJson, isDnfValue, num, round2, parseLadder, normalizeTeam, recomputeTeamScore,
    applyJudgesToStage, computeTieredResults, rankedTimeStages, applyTimeRanks, mergeTeams, publicUser, displayName, teamBudget, cleanStageScore, shortName, renameJudges
} from './lib/campLogic.js';
import {
    parseExtras, effectiveDisplay, effectiveFeatures, maskNotify, ensurePins, cleanMembers, cleanCriteria, cleanSchedule,
    cleanDisplay, cleanSkills, cleanNotify, cleanLeagues, newKey, templateFromCamp, drawPublic,
    DISPLAY_KEYS, FEATURE_KEYS, DISPLAY_PRESETS, DEFAULT_SKILLS, DEFAULT_TAG_SKILLS, TAG_PACKS, BUILTIN_TEMPLATES
} from './lib/features.js';
import { notifyChannels, notifyHeading, standingsText } from './lib/notify.js';
import { mergeForm } from './lib/merge.js';
import { registerFeatureRoutes } from './routes/features.js';
import { registerCrewRoutes } from './routes/crew.js';
import { registerAdminRoutes } from './routes/admin.js';
import { asPending, pendingMarks, withoutPending } from './lib/crew.js';
import {
    hashPassword, isHashed, verifyPassword, randomPassword, randomSecret, createToken, verifyToken, createRateLimiter,
    verifyDecoy, newTotpSecret, verifyTotp
} from './lib/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// A number, or a socket path from the host's app server.
const PORT = /^\d+$/.test(process.env.PORT || '') ? parseInt(process.env.PORT, 10) : (process.env.PORT || 3000);
// Scores and images are stored outside the camp document, so this is rarely reached.
// (Also below MySQL's usual max_allowed_packet.)
const MAX_CAMP_BYTES = 8 * 1024 * 1024;
const ROLES = ['operator', 'head_referee', 'referee'];
const AUDIT_LIMIT = 500;
const MIN_PASSWORD = 6;
const MANAGER_ROLES = ['operator', 'head_referee'];

// Operational limits (all overridable with environment variables).
const envInt = (name, def) => { const v = parseInt(process.env[name], 10); return Number.isFinite(v) && v > 0 ? v : def; };
const DB_TIMEOUT_MS = envInt('DB_TIMEOUT_MS', 10000);        // one database call
const LOCK_WAIT_MS = envInt('LOCK_WAIT_MS', 20000);          // waiting for other writes to the same camp
const LOCK_HOLD_MS = envInt('LOCK_HOLD_MS', 15000);          // one write operation
// Visitors share a limit per IP (a whole venue may have one); each signed-in user has their own,
// so the audience's phones can never use up the referees' share.
const RATE_READ_PER_MIN = envInt('RATE_READ_PER_MIN', 15000);
const RATE_WRITE_PER_MIN = envInt('RATE_WRITE_PER_MIN', 1200);
const RATE_USER_PER_MIN = envInt('RATE_USER_PER_MIN', 600);
const SSE_MAX_PER_IP = envInt('SSE_MAX_PER_IP', 300);
const LIVE_STREAM = process.env.LIVE_STREAM !== '0';         // 0: boards poll instead (hosts that limit long connections)
const BROADCAST_MS = envInt('BROADCAST_MS', 250);            // at most one board update per camp in this time
const SSE_MAX_BACKLOG = 4 * 1024 * 1024;                     // a board that cannot keep up reconnects
const SSE_MAX_TOTAL = envInt('SSE_MAX_TOTAL', 3000);
const BODY_LIMIT_SMALL = process.env.BODY_LIMIT_SMALL || '256kb';
const BODY_LIMIT_LARGE = process.env.BODY_LIMIT_LARGE || '10mb';
const BODY_LIMIT_IMPORT = process.env.BODY_LIMIT_IMPORT || '100mb';
const CACHE_IDLE_MS = envInt('CACHE_IDLE_MINUTES', 10) * 60000;  // unused camps leave the memory cache
const MEDIA_CACHE_BYTES = envInt('MEDIA_CACHE_MB', 64) * 1024 * 1024;
const TRASH_DAYS = envInt('TRASH_DAYS', 30);                      // deleted camps can be restored for this long
const MAX_CONFLICT_RETRIES = 4;
const STARTED_AT = Date.now();

function withTimeout(promise, ms, makeError) {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(makeError()), ms); });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Every database call gets a deadline, so a hanging connection can never freeze the server.
const dbTimeoutError = name => () => new HttpError(503, `پایگاه داده پاسخ نمی‌دهد (${name}). چند لحظه بعد دوباره تلاش کنید.`);
const timed = (fn, name) => (...args) => withTimeout(Promise.resolve().then(() => fn(...args)), DB_TIMEOUT_MS, dbTimeoutError(name));
const store = Object.fromEntries(Object.entries(rawStore).map(([k, fn]) => [k, ['info', 'watchCamp'].includes(k) ? fn : timed(fn, k)]));
const { getSetting, setSetting } = store;

let ready = false;          // true once the session secret / superadmin password are loaded
let lastStartupError = null;

const gzip = promisify(zlib.gzip);
const app = express();
app.disable('x-powered-by');
// Behind a reverse proxy the client address is in X-Forwarded-For (cPanel: 1 proxy).
const trustProxy = (process.env.TRUST_PROXY || '1').trim();
let trustProxyError = null;
try {
    app.set('trust proxy', /^\d+$/.test(trustProxy) ? parseInt(trustProxy, 10) : trustProxy === 'true' ? true : trustProxy === 'false' ? false : trustProxy);
} catch (e) {
    trustProxyError = `TRUST_PROXY="${trustProxy}" is not valid (${e.message}); use a number of proxies, e.g. 1.`;
    app.set('trust proxy', 1);
}
// Installed in a sub-folder (cPanel "Application URL" example.com/camp): BASE_PATH=/camp.
const BASE_PATH = '/' + String(process.env.BASE_PATH || process.env.PASSENGER_BASE_URI || '').trim().replace(/^\/+|\/+$/g, '');
if (BASE_PATH !== '/') app.use((req, res, next) => {
    if (req.url === BASE_PATH || req.url.startsWith(BASE_PATH + '?')) return res.redirect(BASE_PATH + '/' + req.url.slice(BASE_PATH.length));
    if (req.url.startsWith(BASE_PATH + '/')) req.url = req.url.slice(BASE_PATH.length);
    next();
});
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // The pages use inline scripts, so the policy limits where code, data and frames may come from.
    const embeddable = req.path === '/widget.html';
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' data: blob:; frame-src 'self' https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors " + (embeddable ? '*' : "'self'"));
    if (!embeddable) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
});
app.use(compression({ filter: (req, res) => !/event-stream/.test(String(res.getHeader('Content-Type') || '')) && compression.filter(req, res) }));
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders(res, file) {
        // Files with a version in their name never change; everything else is checked on each visit (304).
        const fixed = /[\\/]vendor[\\/]/.test(file);
        res.setHeader('Cache-Control', fixed ? 'public, max-age=2592000' : 'no-cache');
    }
}));

// ---------------------------------------------------------------------------
// Errors & helpers
// ---------------------------------------------------------------------------
class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

// Wraps a handler so thrown HttpErrors become JSON responses (never a double send).
const route = fn => async (req, res) => {
    try {
        await fn(req, res);
    } catch (err) {
        const status = err.status || 500;
        if (status === 500) console.error(err);
        if (!res.headersSent) {
            const message = status === 500 ? 'خطای داخلی سرور' : err.message;
            res.status(status).json({ success: false, status: 'error', error: message, message });
        }
    }
};

function requireId(id, label = 'شناسه') {
    if (!isValidId(id)) throw new HttpError(400, `${label} نامعتبر است.`);
    return id;
}

function isLocked(camp) {
    return camp.locked === true || camp.locked === 1 || camp.locked === '1';
}

function clientIp(req) {
    return req.ip || req.socket.remoteAddress || 'unknown';
}

function fingerprint(secretValue) {
    return crypto.createHash('sha256').update(String(secretValue || '')).digest('hex').slice(0, 12);
}

// Object keys coming from clients (judge keys may be Persian usernames).
function isSafeKey(k) {
    return typeof k === 'string' && k.length > 0 && k.length <= 100 && !['__proto__', 'constructor', 'prototype'].includes(k);
}

// Camp links: chosen by the superadmin (optional) or random.
const CAMP_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const CAMP_ID_HELP = 'لینک اختصاصی فقط می‌تواند شامل حروف انگلیسی، عدد، خط تیره (-) و زیرخط (_) و بین ۳ تا ۶۴ کاراکتر باشد.';

function newRandomCampId() {
    return 'camp_' + crypto.randomBytes(6).toString('hex');
}

// Returns the cleaned custom id, or null when none was requested.
function requestedCampId(raw) {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const id = String(raw).trim();
    if (!CAMP_ID_RE.test(id)) throw new HttpError(400, CAMP_ID_HELP);
    return id;
}

// Writes a new camp, refusing to overwrite an existing one with the same id (also across server instances).
async function createCampUnique(id, camp) {
    try {
        await repo.create(id, { ...camp, createdAt: Date.now() });
    } catch (e) {
        if (e instanceof ExistsError) throw new HttpError(409, `لینک «${id}» قبلاً برای مسابقه دیگری استفاده شده است. لینک دیگری انتخاب کنید.`);
        if (e instanceof TooLargeError) throw tooLarge();
        throw e;
    }
}

function strOrEmpty(v, max = 500) {
    return typeof v === 'string' ? v.slice(0, max) : '';
}

function tooLarge() {
    return new HttpError(413, 'حجم اطلاعات مسابقه بیش از حد مجاز است. تعداد تیم‌ها، کاربران یا متن‌ها را کمتر کنید.');
}

// ---------------------------------------------------------------------------
// Camp state
// ---------------------------------------------------------------------------
function parseCamp(raw) {
    if (!raw) return null;
    const camp = {
        ...raw,
        teams: parseMaybeJson(raw.teams, []),
        stages: parseMaybeJson(raw.stages, []),
        users: parseMaybeJson(raw.users, []),
        fieldJudgingMode: raw.fieldJudgingMode || 'free',
        fieldJudgingValues: parseMaybeJson(raw.fieldJudgingValues, null),
        positiveTags: parseMaybeJson(raw.positiveTags, null),
        negativeTags: parseMaybeJson(raw.negativeTags, null),
        campType: raw.campType || 'simple',
        tieredPointsLadder: parseLadder(parseMaybeJson(raw.tieredPointsLadder, DEFAULT_LADDER)),
        closedStages: parseMaybeJson(raw.closedStages, {}),
        stageTieredResults: parseMaybeJson(raw.stageTieredResults, {}),
        auditLog: parseMaybeJson(raw.auditLog, []),
        announcement: parseMaybeJson(raw.announcement, null),
        activeStageId: raw.activeStageId || null,
        numLang: raw.numLang || 'fa',
        dir: raw.dir || 'rtl'
    };
    if (!Array.isArray(camp.teams)) camp.teams = [];
    if (!Array.isArray(camp.stages)) camp.stages = [];
    if (!Array.isArray(camp.users)) camp.users = [];
    if (!Array.isArray(camp.fieldJudgingValues) || !camp.fieldJudgingValues.length) camp.fieldJudgingValues = DEFAULT_FIELD_JUDGING_VALUES;
    if (!Array.isArray(camp.positiveTags) || !camp.positiveTags.length) camp.positiveTags = DEFAULT_POSITIVE_TAGS;
    if (!Array.isArray(camp.negativeTags) || !camp.negativeTags.length) camp.negativeTags = DEFAULT_NEGATIVE_TAGS;
    if (!isPlainObject(camp.closedStages)) camp.closedStages = {};
    if (!isPlainObject(camp.stageTieredResults)) camp.stageTieredResults = {};
    if (!Array.isArray(camp.auditLog)) camp.auditLog = [];
    if (!isPlainObject(camp.announcement)) camp.announcement = null;
    camp.teams.forEach(t => { normalizeTeam(t); recomputeTeamScore(t); });
    return parseExtras(camp);
}

// A team as others may see it: no PIN, secret cards or private records; the budget as one number.
// forPublic: no usernames, and (unless fullNames) members as first name and initial.
function publicTeam(t, { showNotes = true, forPublic = false, fullNames = true } = {}) {
    const { pin, secretCards, records, ...rest } = t;
    if (forPublic) {
        const marks = withoutPending(t.judgeStageScores);
        rest.judgeStageScores = Object.fromEntries(Object.entries(marks).map(([sid, map]) => [sid, Object.fromEntries(
            Object.entries(map).map(([k, e], i) => (k === OVERRIDE_KEY || !isPlainObject(e) ? [k === OVERRIDE_KEY ? k : 'j' + (i + 1), e] : ['j' + (i + 1), { ...e, judgeKey: 'j' + (i + 1), judgeName: e.judgeName === k ? '' : e.judgeName, recordedBy: undefined, approvedBy: undefined }])))]));
        if (!fullNames) rest.members = t.members.map(m => ({ ...m, name: shortName(m.name) }));
    }
    return {
        ...rest,
        budget: teamBudget(t),
        scoreLogs: t.scoreLogs.map(l => {
            if (!l) return l;
            const out = l.user ? { ...l, user: publicUser(l.user) } : { ...l };
            if (forPublic) { delete out.cancelledBy; if (out.user) out.user = anonymousUser(out.user); }
            if (!showNotes) { delete out.note; delete out.photo; }
            return out;
        })
    };
}

// What the public sees of a referee: a display name and picture, never the username they sign in with.
function anonymousUser(u) {
    const { username, id, ...rest } = publicUser(u) || {};
    return rest;
}

// While the standings are frozen ("hidden table"), the public sees them as they were at that moment.
function frozenTeams(camp) {
    const snap = new Map((camp.frozen.teams || []).map(t => [t.id, t]));
    return camp.teams.map(t => {
        const s = snap.get(t.id);
        return {
            ...t,
            score: s ? s.score : 0,
            stageScores: s ? s.stageScores : {},
            judgeStageScores: {},
            scoreLogs: t.scoreLogs.filter(l => l && (l.createdAt || l.timestamp || 0) <= camp.frozen.at)
        };
    });
}

// What the live board and everyone with the link may see ('public'), or what signed-in referees
// and managers get from the poll ('member'): never passwords, PINs, tokens or the user list.
function publicState(camp, view = 'public') {
    const member = view === 'member';
    const {
        password, users, auditLog, deletedAt, createdAt, clientKey, ownerId, notify, assignments, chanceCards, judgeMessage,
        appeals, moments, decisions, rounds, registration, calibration, scoreCap, frozen, draw, lockedBy, messages, linkSalt, ...rest
    } = camp;
    const display = effectiveDisplay(camp.display);
    const masked = frozen && !member;
    const teams = (masked ? frozenTeams(camp) : camp.teams).map(t => publicTeam(t, { showNotes: display.notes || member, forPublic: !member, fullNames: effectiveFeatures(camp.features).fullNames }));
    const out = {
        ...rest, locked: isLocked(camp), archived: !!camp.archived, teams,
        display, features: effectiveFeatures(camp.features),
        frozen: frozen ? { at: frozen.at } : null,
        registration: { open: !!registration.open },
        varOpen: appeals.filter(a => a.status === 'open').map(a => ({ id: a.id, teamId: a.teamId, stageId: a.stageId || null })),
        rounds: rounds.map(r => ({
            id: r.id, title: r.title, question: r.question, options: r.options, status: r.status, revealed: !!r.revealed,
            submitted: Object.keys(decisions[r.id] || {}).length,
            decisions: r.revealed ? Object.fromEntries(Object.entries(decisions[r.id] || {}).map(([tid, d]) => [tid, d.optionId])) : undefined
        }))
    };
    // The team draw is shown (as a summary without the names still in the pots) only while it is live.
    const drawView = drawPublic(draw, camp.teams);
    if (drawView) out.draw = drawView;
    if (masked) { out.closedStages = frozen.closedStages || {}; out.stageTieredResults = frozen.stageTieredResults || {}; }
    if (member) {
        out.judgeMessage = judgeMessage;
        // The messages themselves are personal (GET /api/messages); this only tells that there is something new.
        out.messagesAt = messages.reduce((n, m) => Math.max(n, m.at, ...m.replies.map(r => r.at)), 0);
        out.assignments = assignments;
        out.scoreCap = scoreCap;
        out.appeals = appeals;
        out.calibration = { cases: calibration.cases.filter(c => c.open).map(({ expected, ...c }) => c) };
    }
    return out;
}

// Superadmin edit form: everything except password hashes and notification tokens.
function adminState(camp) {
    return {
        ...publicState(camp, 'member'),
        password: '',
        hasPassword: !!camp.password,
        users: camp.users.map(u => ({ ...u, password: '', hasPassword: !!u.password })),
        teams: camp.teams.map(t => ({ ...publicTeam(t), pin: t.pin || '', secretCards: t.secretCards || [] })),
        notify: maskNotify(camp.notify),
        clientKey: camp.clientKey || '',
        chanceCards: camp.chanceCards,
        rounds: camp.rounds,
        calibration: { cases: camp.calibration.cases },
        registration: { open: !!camp.registration.open, requests: camp.registration.requests }
    };
}

const sseClients = new Map(); // Map<campId, Set<Response>>
const screensOf = set => (set ? [...set].filter(r => !r.previewOnly).length : 0);
const sseByIp = new Map();    // Map<ip, open connections>

function sendToClients(id, payload) {
    const clients = sseClients.get(id);
    if (!clients) return;
    for (const client of clients) {
        // A stalled connection must not pile up updates in memory: drop it, the board reconnects.
        if (client.writableLength > SSE_MAX_BACKLOG) { clients.delete(client); client.destroy(); continue; }
        try { client.write(payload); } catch (e) { clients.delete(client); }
    }
}

// Boards get the whole state once, then only what changed: top-level fields and changed teams.
const lastSent = new Map(); // campId -> { fields: Map(key -> json), teams: Map(id -> json), order }
function boardParts(entry) {
    const { teams, ...fields } = publicState(repo.campOf(entry));
    return {
        fields: new Map(Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => [k, stableStringify(v)])),
        teams: new Map(teams.map(t => [t.id, stableStringify(t)])),
        order: JSON.stringify(teams.map(t => t.id))
    };
}
function boardPatch(prev, next) {
    const fields = [...next.fields].filter(([k, v]) => prev.fields.get(k) !== v).map(([k, v]) => `${JSON.stringify(k)}:${v}`);
    const removed = [...prev.fields.keys()].filter(k => !next.fields.has(k));
    const teams = [...next.teams].filter(([id, v]) => prev.teams.get(id) !== v).map(([, v]) => v);
    if (!fields.length && !removed.length && !teams.length && prev.order === next.order) return null;
    return `{"fields":{${fields.join(',')}},"removed":${JSON.stringify(removed)},"teams":[${teams.join(',')}],"order":${next.order}}`;
}

// Called by the cache after every change, whether made here or by another server process.
const pendingBroadcast = new Set();
function scheduleBroadcast(id, entry) {
    if (!sseClients.get(id)?.size) return;
    if (!entry) return sendToClients(id, 'event: deleted\ndata: {}\n\n');
    if (pendingBroadcast.has(id)) return;
    pendingBroadcast.add(id);
    setTimeout(async () => { // several changes in a row become one update
        pendingBroadcast.delete(id);
        try {
            const current = await repo.get(id); // the newest state, also when the entry was reloaded
            if (!sseClients.get(id)?.size) return;
            if (!current || current.doc.deletedAt) return sendToClients(id, 'event: deleted\ndata: {}\n\n');
            const next = boardParts(current);
            const patch = boardPatch(lastSent.get(id) || { fields: new Map(), teams: new Map(), order: '' }, next);
            lastSent.set(id, next);
            if (patch) sendToClients(id, `event: patch\ndata: ${patch}\n\n`);
        } catch (e) { console.error('[board]', e.message); }
    }, BROADCAST_MS);
}

// Full-screen "score" animation on live boards for each new instant score.
function sendSplash(id, entry, log) {
    if (!sseClients.get(id)?.size) return;
    const camp = repo.campOf(entry);
    if (camp.frozen) return; // the standings are hidden at the moment
    if (log.chance || log.round || log.bulk) return; // a chance card / decision has its own announcement; points for many teams at once only move the table
    const team = camp.teams.find(t => t.id === log.teamId);
    if (!team) return;
    sendToClients(id, `event: splash\ndata: ${JSON.stringify({
        teamId: team.id, delta: log.value, teamName: team.name, score: team.score,
        user: anonymousUser(log.user), tag: log.tag || '', logId: log.id,
        image: team.image || '', happyImage: team.happyImage || '', sadImage: team.sadImage || '',
        teamColor: team.color || '#3b82f6'
    })}\n\n`);
}

const repo = createCampRepo(store, {
    parse: parseCamp,
    publicView: publicState,
    maxDocBytes: MAX_CAMP_BYTES,
    idleMs: CACHE_IDLE_MS,
    isInUse: id => !!sseClients.get(id)?.size,
    onChange: scheduleBroadcast,
    onInstant: sendSplash
});

// Cached camp (never mutate the returned object). Camps in the trash count as missing.
async function loadEntry(id, { includeDeleted = false } = {}) {
    const entry = await repo.get(id);
    if (!entry || (!includeDeleted && entry.doc.deletedAt)) return null;
    return entry;
}

async function loadCamp(id, opts) {
    const entry = await loadEntry(id, opts);
    return entry ? repo.campOf(entry) : null;
}

async function loadCampOr404(id, opts) {
    const camp = await loadCamp(id, opts);
    if (!camp) throw new HttpError(404, 'مسابقه یافت نشد.');
    return camp;
}

setInterval(() => {
    for (const [id, clients] of sseClients.entries()) {
        if (clients.size === 0) { sseClients.delete(id); lastSent.delete(id); continue; }
        sendToClients(id, 'event: ping\ndata: 1\n\n'); // keeps proxies open and lets boards detect a dead connection
    }
}, 15000).unref();

// Per-camp mutex so concurrent requests never overwrite each other's changes.
// Waiting and holding are both time-limited, so one stuck request cannot block a camp forever.
const campLocks = new Map();
async function withLock(id, fn) {
    const prev = campLocks.get(id) || Promise.resolve();
    let release;
    const current = new Promise(resolve => { release = resolve; });
    const tail = prev.then(() => current);
    campLocks.set(id, tail);
    const lease = { expired: false };
    try {
        await withTimeout(prev, LOCK_WAIT_MS, () => new HttpError(503, 'سرور مشغول ثبت تغییرات دیگر این مسابقه است. چند لحظه بعد دوباره تلاش کنید.'));
        return await withTimeout(Promise.resolve().then(() => fn(lease)), LOCK_HOLD_MS, () => {
            lease.expired = true;
            console.error(`[lock] operation on camp ${id} exceeded ${LOCK_HOLD_MS} ms; lock released`);
            return new HttpError(503, 'انجام عملیات بیش از حد طول کشید و لغو شد. لطفاً دوباره تلاش کنید.');
        });
    } finally {
        release();
        if (campLocks.get(id) === tail) campLocks.delete(id);
    }
}

// Load → mutate (a copy) → save → broadcast, under the camp lock of this server instance.
// Another instance may have changed the camp in the meantime: then the save is refused
// (revision check) and the operation runs again on the fresh data.
async function mutateCamp(id, { allowLocked = false, allowDeleted = false } = {}, mutate) {
    return withLock(id, async lease => {
        for (let attempt = 0; ; attempt++) {
            const entry = await repo.get(id, { fresh: attempt > 0 });
            if (!entry || (!allowDeleted && entry.doc.deletedAt)) throw new HttpError(404, 'مسابقه یافت نشد.');
            const { camp, baseLogs } = repo.snapshot(entry);
            if (!allowLocked && isLocked(camp)) throw new HttpError(403, 'این مسابقه قفل شده است.');
            const rankedBefore = rankedTimeStages(camp).map(s => s.id);
            const result = await mutate(camp);
            let changes = result && result.changes;
            if (changes && ['teams', 'stages', 'campType', 'timeScoring', 'tieredPointsLadder'].some(k => changes[k] !== undefined)) {
                const next = { ...camp, ...changes };
                if (applyTimeRanks(next, rankedBefore)) changes = { ...changes, teams: next.teams };
            }
            if (changes && result.audit) {
                const { user, action, details } = result.audit;
                const item = {
                    id: 'a_' + crypto.randomBytes(5).toString('hex'), ts: Date.now(),
                    by: { username: user.username, name: displayName(user), role: user.role }, action, details: details || {}
                };
                // What this change replaced, so it can be undone from the history (small changes only).
                const undo = result.noUndo ? null : buildUndo(repo.campOf(entry), changes);
                if (undo) item.undo = undo;
                const log = [...camp.auditLog, item].slice(-AUDIT_LIMIT);
                for (let i = 0; i < log.length - UNDO_KEEP; i++) if (log[i].undo) { const { undo: _old, ...rest } = log[i]; log[i] = rest; }
                changes = { ...changes, auditLog: log };
            }
            if (!changes || !Object.keys(changes).length) return { ...(result || {}), camp };
            // A timed-out operation must not write after the lock has passed to the next request.
            if (lease.expired) throw new HttpError(503, 'انجام عملیات بیش از حد طول کشید و لغو شد.');
            try {
                await repo.commit(entry, changes, { baseLogs });
            } catch (e) {
                if (e instanceof ConflictError) {
                    if (attempt < MAX_CONFLICT_RETRIES) continue;
                    throw new HttpError(409, 'هم‌زمان تغییر دیگری روی این مسابقه ثبت شد. لطفاً دوباره تلاش کنید.');
                }
                if (e instanceof TooLargeError) throw tooLarge();
                if (e instanceof NotFoundError) throw new HttpError(404, 'مسابقه یافت نشد.');
                throw e;
            }
            return { ...(result || {}), camp: repo.campOf(entry) };
        }
    });
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
let SESSION_SECRET = process.env.SESSION_SECRET || null;
let superadminHash = null;
const loginLimiter = createRateLimiter({ max: 10, windowMs: 5 * 60 * 1000 });     // per account and IP
const loginIpLimiter = createRateLimiter({ max: 150, windowMs: 5 * 60 * 1000 });  // all accounts of one IP
let totpLastStep = 0;
const TOO_MANY_TRIES = 'تلاش‌های ناموفق زیاد بود. چند دقیقه دیگر دوباره امتحان کنید.';

// Counts an attempt before the password is checked (parallel guesses count too). Returns a
// function to call after a successful sign-in, which takes only this attempt back.
function loginAttempt(req, account) {
    const ip = clientIp(req), keys = [[loginLimiter, `${account}|${ip}`], [loginIpLimiter, ip]];
    const ok = keys.map(([l, k]) => l.check(k)).every(Boolean);
    if (!ok) throw new HttpError(429, TOO_MANY_TRIES);
    return () => keys.forEach(([l, k]) => l.refund(k));
}

async function initSecurity() {
    if (!SESSION_SECRET) {
        // Created once and shared by every server instance (the first one to start wins).
        SESSION_SECRET = await getSetting('session_secret') || await store.createSettingIfAbsent('session_secret', randomSecret());
    }
    superadminHash = await loadSuperadminHash({ generate: true });
    if (process.env.SUPERADMIN_PASS_RESET === '1') await setSetting('superadmin_totp', null);
    ready = true;
}

// A password changed from the panel wins over the environment variable,
// unless SUPERADMIN_PASS_RESET=1 is set (recovery when the password is forgotten).
let envSuperadminHash = null;
async function loadSuperadminHash({ generate = false } = {}) {
    const custom = process.env.SUPERADMIN_PASS_RESET === '1' ? null : await getSetting('superadmin_password_custom');
    if (custom) return custom;
    if (process.env.SUPERADMIN_PASS) {
        if (!envSuperadminHash) {
            if (process.env.SUPERADMIN_PASS === 'admin123') console.warn('⚠️  SUPERADMIN_PASS is the well-known default "admin123". Please change it.');
            // Same salt on every instance → same hash → a superadmin session works on all of them.
            const salt = crypto.createHmac('sha256', SESSION_SECRET).update('superadmin-env-salt').digest('hex').slice(0, 32);
            envSuperadminHash = await hashPassword(process.env.SUPERADMIN_PASS, salt);
        }
        return envSuperadminHash;
    }
    let stored = await getSetting('superadmin_password_hash');
    if (!stored && generate) {
        const generated = randomPassword(14);
        const hash = await hashPassword(generated);
        stored = await store.createSettingIfAbsent('superadmin_password_hash', hash);
        console.log('==============================================================');
        if (stored === hash) {
            console.log(`🔐 Generated superadmin password: ${generated}`);
            console.log('   Set SUPERADMIN_PASS to choose your own.');
        } else {
            console.log('🔐 The superadmin password was generated by another server instance (see its log),');
            console.log('   or set SUPERADMIN_PASS to choose your own.');
        }
        console.log('==============================================================');
    }
    return stored;
}

// The superadmin password may have been changed on another server instance.
let superadminCheckedAt = 0;
async function refreshSuperadminHash(force = false) {
    if (!ready || (!force && Date.now() - superadminCheckedAt < 3000)) return false;
    superadminCheckedAt = Date.now();
    const h = await loadSuperadminHash();
    if (!h || h === superadminHash) return false;
    superadminHash = h;
    return true;
}
setInterval(() => { refreshSuperadminHash(true).catch(() => {}); }, 60000).unref();

// Configuration problems that do not stop the server but are reported by /health.
function configWarnings() {
    const w = [];
    if (process.env.SUPERADMIN_PASS === 'admin123') w.push('SUPERADMIN_PASS is the well-known default "admin123".');
    if (adapterName === 'memory') w.push('DB_ADAPTER=memory: data is lost when the server restarts.');
    return w;
}

// Fatal configuration errors are reported clearly at startup instead of failing on the first request.
function validateConfig() {
    const errors = [];
    if (adapterName === 'mysql' && (!process.env.DB_NAME || !process.env.DB_USER)) errors.push('DB_NAME and DB_USER (and DB_PASSWORD) are required for MySQL.');
    return errors;
}

function readToken(req) {
    return req.get('X-Auth-Token') || '';
}

async function requireSuperadmin(req) {
    const p = verifyToken(readToken(req), SESSION_SECRET);
    if (p && p.t === 'sa' && p.pv !== fingerprint(superadminHash)) await refreshSuperadminHash();
    if (!p || p.t !== 'sa' || p.pv !== fingerprint(superadminHash)) throw new HttpError(401, 'نشست سوپرادمین نامعتبر یا منقضی شده است. دوباره وارد شوید.');
}

// ---- Organizers: limited admin accounts that only see and manage their own camps ----
let organizersCache = { list: null, until: 0 };
async function getOrganizers(fresh = false) {
    if (fresh || !organizersCache.list || organizersCache.until < Date.now()) {
        const list = await getSetting('organizers');
        organizersCache = { list: Array.isArray(list) ? list : [], until: Date.now() + 10000 };
    }
    return organizersCache.list;
}
async function saveOrganizers(list) {
    await setSetting('organizers', list);
    organizersCache = { list, until: Date.now() + 10000 };
}

// A session in use is extended before it runs out (a competition day can be longer than a session).
function renewToken(req, res) {
    const p = verifyToken(readToken(req), SESSION_SECRET);
    if (!p || p.exp - Date.now() / 1000 > 10 * 3600) return;
    const { exp, ...payload } = p;
    res.setHeader('X-New-Token', createToken(payload, SESSION_SECRET));
}

// Superadmin ({ super: true }) or organizer ({ super: false, orgId }).
async function requireAdmin(req) {
    const p = verifyToken(readToken(req), SESSION_SECRET);
    if (p && p.t === 'org') {
        let org = (await getOrganizers()).find(o => o.id === p.oid);
        if (!org || p.pv !== fingerprint(org.password)) org = (await getOrganizers(true)).find(o => o.id === p.oid);
        if (!org || org.disabled || p.pv !== fingerprint(org.password)) throw new HttpError(401, 'نشست نامعتبر یا منقضی شده است. دوباره وارد شوید.');
        return { super: false, orgId: org.id, name: org.name || org.username };
    }
    await requireSuperadmin(req);
    return { super: true };
}

function assertCampAccess(admin, camp) {
    if (!admin.super && (!camp || camp.ownerId !== admin.orgId)) throw new HttpError(404, 'مسابقه یافت نشد.');
}

// Mutation by an admin: organizers only touch their own camps.
// Everything an admin does to a camp is in its history (action: the kind of change).
function adminMutate(admin, id, opts, action, fn, details = {}) {
    const user = admin.super ? { username: 'superadmin', firstName: 'سوپرادمین', role: 'superadmin' } : { username: 'organizer', firstName: admin.name, role: 'organizer' };
    return mutateCamp(id, opts, async camp => {
        assertCampAccess(admin, camp);
        return { noUndo: true, audit: { user, action, details }, ...await fn(camp) };
    });
}

function findCampUser(camp, username) {
    const user = camp.users.find(u => u && u.username === username);
    if (user) return { user, secret: user.password };
    if (username === 'admin' && camp.password) {
        return {
            user: { id: 'admin', role: 'operator', firstName: 'اپراتور', lastName: 'اصلی', username: 'admin', profilePic: camp.adminProfilePic || '' },
            secret: camp.password
        };
    }
    return null;
}

// Returns the logged-in user of this camp (with the role currently stored in the camp).
function requireCampUser(req, camp, roles = ROLES) {
    const p = verifyToken(readToken(req), SESSION_SECRET);
    if (!p || p.t !== 'camp' || p.campId !== camp.id) throw new HttpError(401, 'نشست شما منقضی شده است. لطفاً دوباره وارد شوید.');
    const found = findCampUser(camp, p.username);
    if (!found || p.pv !== fingerprint(found.secret)) throw new HttpError(401, 'نشست شما منقضی شده است. لطفاً دوباره وارد شوید.');
    const role = ROLES.includes(found.user.role) ? found.user.role : 'referee';
    if (!roles.includes(role)) throw new HttpError(403, 'شما دسترسی لازم برای این عملیات را ندارید.');
    return { ...found.user, role };
}

function campTokenFor(camp, username, secret) {
    return createToken({ t: 'camp', campId: camp.id, username, pv: fingerprint(secret) }, SESSION_SECRET);
}

// ---------------------------------------------------------------------------
// Input sanitising for setup / settings
// ---------------------------------------------------------------------------
// existing: the stored stages — fields a form leaves out (criteria, schedule) keep their stored value.
function cleanStages(stages, existing = []) {
    if (!Array.isArray(stages)) throw new HttpError(400, 'فهرست مراحل نامعتبر است.');
    const prev = new Map((existing || []).map(s => [s.id, s]));
    return stages.map(raw => {
        requireId(raw && raw.id, 'شناسه مرحله');
        const old = prev.get(raw.id) || {};
        const s = { ...raw };
        if (!('criteria' in raw) && old.criteria) s.criteria = old.criteria;
        if (!('startAt' in raw) && old.startAt) s.startAt = old.startAt;
        if (!('durationMin' in raw) && old.durationMin) s.durationMin = old.durationMin;
        const multiplier = parseFloat(s.multiplier);
        return {
            ...s,
            name: strOrEmpty(s.name, 200),
            unit: ['points', 'time', 'time_asc', 'time_desc'].includes(s.unit) ? s.unit : 'points',
            timeOrder: s.timeOrder === 'desc' ? 'desc' : 'asc',
            multiplier: Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1,
            criteria: cleanCriteria(s.criteria),
            ...cleanSchedule(s)
        };
    });
}

function cleanTeamDefs(teams) {
    if (!Array.isArray(teams)) throw new HttpError(400, 'فهرست تیم‌ها نامعتبر است.');
    const seen = new Set();
    return teams.map(t => {
        requireId(t && t.id, 'شناسه تیم');
        if (seen.has(t.id)) throw new HttpError(400, 'شناسه تیم تکراری است.');
        seen.add(t.id);
        return {
            ...t,
            name: strOrEmpty(t.name, 200),
            color: strOrEmpty(t.color, 64),
            image: strOrEmpty(t.image, 2_000_000),
            happyImage: strOrEmpty(t.happyImage, 2_000_000),
            sadImage: strOrEmpty(t.sadImage, 2_000_000),
            // Left out by a form → the stored value is kept (see mergeTeams).
            members: t.members === undefined ? undefined : cleanMembers(t.members),
            division: t.division === undefined ? undefined : strOrEmpty(t.division, 64)
        };
    });
}

function cleanStringList(list, fallback) {
    if (!Array.isArray(list)) return fallback;
    const out = list.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 100));
    return out.length ? out : fallback;
}

function cleanNumberList(list, fallback) {
    if (!Array.isArray(list)) return fallback;
    const out = list.map(x => parseInt(x, 10)).filter(x => Number.isFinite(x) && x > 0);
    return out.length ? out : fallback;
}

// Users from the superadmin form. An empty password keeps the existing one.
// New passwords are hashed in parallel on the thread pool.
async function cleanUsers(users, existingUsers = [], bank = []) {
    if (!Array.isArray(users)) return [];
    const byName = new Map(existingUsers.map(u => [u.username, u]));
    const byId = new Map(existingUsers.filter(u => u.id).map(u => [u.id, u]));
    const seen = new Set();
    return Promise.all(users.map(async u => {
        const username = strOrEmpty(u && u.username, 100).trim();
        if (!username) throw new HttpError(400, 'نام کاربری خالی است.');
        if (seen.has(username)) throw new HttpError(400, `نام کاربری «${username}» تکراری است.`);
        seen.add(username);
        const prev = (u.id && byId.get(u.id)) || byName.get(username);
        let password;
        if (typeof u.password === 'string' && u.password !== '') password = await hashPassword(requireNewPassword(u.password, username));
        else if (prev && prev.password) password = prev.password;
        else if (u.personId && bank.some(p => p.id === u.personId)) password = bank.find(p => p.id === u.personId).password; // chosen from the people list
        else throw new HttpError(400, `رمز عبور کاربر «${username}» الزامی است.`);
        return {
            id: isValidId(u.id) ? u.id : 'u_' + crypto.randomBytes(5).toString('hex'),
            firstName: strOrEmpty(u.firstName, 100),
            lastName: strOrEmpty(u.lastName, 100),
            username,
            password,
            role: ROLES.includes(u.role) ? u.role : 'referee',
            profilePic: strOrEmpty(u.profilePic, 2_000_000)
        };
    }));
}

// ---------------------------------------------------------------------------
// Health, readiness, request size and rate limits
// ---------------------------------------------------------------------------
// For uptime monitors / load balancers: 200 when the server and database work, otherwise 503.
app.get('/health', async (req, res) => {
    const started = Date.now();
    let db = { ok: false };
    try {
        await withTimeout(rawStore.getSetting('session_secret'), 3000, () => new Error('timeout'));
        db = { ok: true, latencyMs: Date.now() - started };
    } catch (e) {
        db = { ok: false, error: e.message === 'timeout' ? 'database did not answer within 3 s' : 'database error' };
    }
    const healthy = ready && db.ok;
    const admin = ready && await requireSuperadmin(req).then(() => true, () => false);
    res.setHeader('Cache-Control', 'no-store');
    // Details only for the superadmin.
    if (!admin) return res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : (ready ? 'degraded' : 'starting'), db: { ok: db.ok } });
    let sse = 0;
    for (const set of sseClients.values()) sse += set.size;
    res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : (ready ? 'degraded' : 'starting'),
        db,
        adapter: adapterName,
        media: rawStore.info().media,
        cachedCamps: repo.size(),
        uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
        liveBoards: sse,
        startupError: ready ? undefined : (lastStartupError || undefined),
        warnings: configWarnings()
    });
});

const API_PREFIXES = ['/api', '/login', '/setup', '/superadmin'];
const isApiPath = p => API_PREFIXES.some(pre => p === pre || p.startsWith(pre + '/') || p.startsWith(pre + '?'));

// Until the database is reachable, API calls get a clear "starting" answer (static pages still load).
// Hosts start the app on the first visit: that visitor waits a moment instead of seeing an error.
let startup = null;
app.use(async (req, res, next) => {
    if (ready || !isApiPath(req.path)) return next();
    if (startup) await Promise.race([startup, new Promise(r => setTimeout(r, 6000))]);
    if (ready) return next();
    res.setHeader('Retry-After', '5');
    res.status(503).json({ success: false, error: 'سرور در حال راه‌اندازی است. چند لحظه بعد دوباره تلاش کنید.', message: 'سرور در حال راه‌اندازی است. چند لحظه بعد دوباره تلاش کنید.' });
});

// Per-IP rate limits (generous: a whole venue often shares one public IP).
const readLimiter = createRateLimiter({ max: RATE_READ_PER_MIN, windowMs: 60000 });
const writeLimiter = createRateLimiter({ max: RATE_WRITE_PER_MIN, windowMs: 60000 });
const userLimiter = createRateLimiter({ max: RATE_USER_PER_MIN, windowMs: 60000 });
app.use((req, res, next) => {
    if (!isApiPath(req.path)) return next();
    const p = readToken(req) ? verifyToken(readToken(req), SESSION_SECRET) : null;
    const ip = clientIp(req);
    const ok = p ? userLimiter.check(`${p.t}:${p.campId || p.oid || ''}:${p.username || ''}:${p.t === 'camp' ? '' : ip}`)
        : req.method === 'GET' ? readLimiter.check('r:' + ip) : writeLimiter.check('w:' + ip);
    if (ok) return next();
    res.setHeader('Retry-After', '60');
    res.status(429).json({ success: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است. یک دقیقه بعد دوباره تلاش کنید.', message: 'تعداد درخواست‌ها بیش از حد مجاز است. یک دقیقه بعد دوباره تلاش کنید.' });
});

// Large bodies (images) only for the few routes that carry them, and only for signed-in users:
// an anonymous request is rejected before its body is read.
const LARGE_BODY_ROUTES = new Set(['/setup', '/api', '/api/settings', '/api/user/profile-pic', '/api/instant', '/api/advanced', '/superadmin/import', '/superadmin/settings', '/superadmin/people']);
const jsonSmall = express.json({ limit: BODY_LIMIT_SMALL });
const jsonLarge = express.json({ limit: BODY_LIMIT_LARGE });
const jsonImport = express.json({ limit: BODY_LIMIT_IMPORT });
app.use((req, res, next) => {
    if (req.method !== 'POST' || !LARGE_BODY_ROUTES.has(req.path)) return jsonSmall(req, res, next);
    if (!verifyToken(readToken(req), SESSION_SECRET)) {
        return res.status(401).json({ success: false, error: 'برای این عملیات باید وارد شوید.', message: 'برای این عملیات باید وارد شوید.' });
    }
    return (req.path === '/superadmin/import' ? jsonImport : jsonLarge)(req, res, next);
});

// ---------------------------------------------------------------------------
// Images (team pictures, logos, profile photos): stored once, cached by browsers for a year.
// ---------------------------------------------------------------------------
const mediaCache = new Map(); // name -> { data, type } (least recently used first)
let mediaCacheBytes = 0;
function rememberMedia(name, item) {
    if (item.data.length > MEDIA_CACHE_BYTES / 4) return;
    mediaCache.set(name, item);
    mediaCacheBytes += item.data.length;
    for (const [k, v] of mediaCache) {
        if (mediaCacheBytes <= MEDIA_CACHE_BYTES) break;
        mediaCache.delete(k);
        mediaCacheBytes -= v.data.length;
    }
}

app.get('/media/:name', route(async (req, res) => {
    const name = req.params.name;
    if (!MEDIA_NAME_RE.test(name)) throw new HttpError(404, 'تصویر یافت نشد.');
    let item = mediaCache.get(name);
    if (item) { mediaCache.delete(name); mediaCache.set(name, item); }
    else {
        if (!ready) throw new HttpError(503, 'سرور در حال راه‌اندازی است.');
        const found = await store.getMedia(name);
        if (!found) throw new HttpError(404, 'تصویر یافت نشد.');
        item = { data: Buffer.from(found.data), type: MEDIA_TYPES[name.split('.').pop()] };
        rememberMedia(name, item);
    }
    // The name is the hash of the content, so the file never changes.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', '"' + name + '"');
    // Uploaded SVGs must never run scripts when opened directly.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    if (req.get('If-None-Match') === '"' + name + '"') return res.status(304).end();
    res.type(item.type).send(item.data);
}));

// ---------------------------------------------------------------------------
// Global settings
// ---------------------------------------------------------------------------
// Read by every page load; cached briefly (another server instance may change it).
let systemLogoCache = { value: null, until: 0 };
// Server clock for live timers (devices' clocks are often off by seconds or minutes).
app.get('/api/time', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ now: Date.now() });
});

app.get('/api/settings', route(async (req, res) => {
    if (systemLogoCache.until < Date.now()) {
        let value = await getSetting('systemLogo');
        if (typeof value === 'string' && value.startsWith('data:image/')) { // stored before images moved out
            value = await repo.externalize(value);
            await setSetting('systemLogo', value);
        }
        systemLogoCache = { value, until: Date.now() + 30000 };
    }
    res.json({ systemLogo: systemLogoCache.value });
}));

app.post('/api/settings', route(async (req, res) => {
    await requireSuperadmin(req);
    const { key, value } = req.body || {};
    if (key !== 'systemLogo') throw new HttpError(400, 'کلید تنظیمات مجاز نیست.');
    if (typeof value !== 'string' || value.length > 2_000_000) throw new HttpError(400, 'مقدار نامعتبر است.');
    const stored = await repo.externalize(value);
    await setSetting(key, stored);
    systemLogoCache = { value: stored, until: Date.now() + 30000 };
    res.json({ success: true, value: stored });
}));

// ---------------------------------------------------------------------------
// Superadmin
// ---------------------------------------------------------------------------
app.post('/superadmin/login', route(async (req, res) => {
    const password = req.body && req.body.password;
    const fileProblem = await ctx.checkPasswordFile();
    const orgUser = req.body && typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const succeeded = loginAttempt(req, orgUser ? 'org:' + orgUser.slice(0, 60) : 'sa');
    if (orgUser) {
        const org = (await getOrganizers(true)).find(o => o.username === orgUser && !o.disabled);
        if (!(org ? await verifyPassword(password, org.password) : await verifyDecoy(password))) return res.json({ success: false, message: 'نام کاربری یا رمز عبور اشتباه است!' });
        succeeded();
        return res.json({ success: true, role: 'organizer', name: org.name || org.username, token: createToken({ t: 'org', oid: org.id, pv: fingerprint(org.password) }, SESSION_SECRET) });
    }
    let ok = await verifyPassword(password, superadminHash);
    // Changed on another server process?
    if (!ok && await refreshSuperadminHash()) ok = await verifyPassword(password, superadminHash);
    if (!ok) {
        return res.json({ success: false, message: fileProblem || 'رمز عبور سوپرادمین اشتباه است!' });
    }
    const totpSecret = await getSetting('superadmin_totp');
    if (totpSecret) {
            const code = req.body.code;
        if (!code) { succeeded(); return res.json({ success: false, needCode: true, message: 'کد ۶ رقمی برنامه احراز هویت را وارد کنید.' }); }
        const step = verifyTotp(totpSecret, code);
        if (!step || step <= totpLastStep) return res.json({ success: false, needCode: true, message: 'کد تأیید اشتباه یا منقضی است.' });
        totpLastStep = step; // a code works once
    }
    succeeded();
    res.json({ success: true, role: 'superadmin', token: createToken({ t: 'sa', pv: fingerprint(superadminHash) }, SESSION_SECRET) });
}));

// Two-step sign-in of the superadmin: "start" returns a new secret, "enable" confirms it with a code.
app.get('/superadmin/totp', route(async (req, res) => {
    await requireSuperadmin(req);
    res.json({ success: true, enabled: !!await getSetting('superadmin_totp') });
}));
app.post('/superadmin/totp', route(async (req, res) => {
    await requireSuperadmin(req);
    const b = req.body || {};
    const done = loginAttempt(req, 'sa-totp');
    if (!await verifyPassword(b.password, superadminHash)) throw new HttpError(400, 'رمز عبور فعلی اشتباه است.');
    if (b.op === 'start') {
        const secret = newTotpSecret();
        await setSetting('superadmin_totp_pending', secret); // the next request may reach another process
        done();
        return res.json({ success: true, secret, url: `otpauth://totp/SimCamp:superadmin?secret=${secret}&issuer=SimCamp` });
    }
    if (b.op === 'enable') {
        const secret = await getSetting('superadmin_totp_pending');
        if (!secret || !verifyTotp(secret, b.code)) throw new HttpError(400, 'کد تأیید اشتباه یا منقضی است.');
        await setSetting('superadmin_totp', secret);
        await setSetting('superadmin_totp_pending', null);
    } else if (b.op === 'disable') await setSetting('superadmin_totp', null);
    else throw new HttpError(400, 'عملیات نامعتبر است.');
    done();
    res.json({ success: true });
}));

// Who is signed in to the superadmin panel.
app.get('/superadmin/me', route(async (req, res) => {
    const admin = await requireAdmin(req);
    res.json({ success: true, role: admin.super ? 'superadmin' : 'organizer', name: admin.name || '' });
}));

const CAMP_LIST_FIELDS = ['orgName', 'title', 'locked', 'campType', 'archived', 'deletedAt', 'ownerId', 'teams', 'stages', 'createdAt'];
const visibleTo = admin => c => admin.super || c.ownerId === admin.orgId;

app.get('/superadmin/camps', route(async (req, res) => {
    const admin = await requireAdmin(req);
    renewToken(req, res);
    const all = await store.listCamps(CAMP_LIST_FIELDS);
    purgeExpiredTrash(all).catch(e => console.error('[trash]', e.message));
    const mine = all.filter(visibleTo(admin));
    const orgNames = admin.super ? new Map((await getOrganizers()).map(o => [o.id, o.name || o.username])) : new Map();
    const camps = mine.filter(c => !c.deletedAt).map(c => ({
        id: c.id, orgName: c.orgName, title: c.title, locked: isLocked(c), campType: c.campType, archived: !!c.archived,
        owner: c.ownerId ? orgNames.get(c.ownerId) || '' : '',
        teamCount: (c.teams || []).length, stageCount: (c.stages || []).length, createdAt: c.createdAt || null
    }));
    res.json({ success: true, camps, trashCount: mine.length - camps.length });
}));

app.get('/superadmin/camps/:id', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const camp = await loadCamp(requireId(req.params.id));
    if (!camp || !visibleTo(admin)(camp)) return res.json({ success: false, message: 'یافت نشد' });
    res.json({ success: true, camp: adminState(camp) });
}));

app.post('/superadmin/camps/:id/lock', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    await adminMutate(admin, id, { allowLocked: true }, req.body && req.body.locked ? 'admin_lock' : 'admin_unlock', () => ({ changes: { locked: req.body && req.body.locked ? 1 : 0, lockedBy: 'admin' } }));
    res.json({ success: true });
}));

app.post('/superadmin/camps/:id/archive', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    await adminMutate(admin, id, { allowLocked: true }, req.body && req.body.archived ? 'admin_archive' : 'admin_unarchive', () => ({ changes: { archived: !!(req.body && req.body.archived) } }));
    res.json({ success: true });
}));

// Read-only report link for the client organisation (analysis room without signing in).
app.post('/superadmin/camps/:id/client_key', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    const revoke = (req.body || {}).op === 'revoke';
    const key = revoke ? '' : newKey();
    await adminMutate(admin, id, { allowLocked: true }, 'admin_report_link', () => ({ changes: { clientKey: key } }));
    res.json({ success: true, key });
}));

function verifyClientKey(camp, key) {
    const k = camp.clientKey || '';
    const a = Buffer.from(String(key)), b = Buffer.from(k);
    return !!k && a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Settings of the optional features accepted from the superadmin form.
const ADVANCED_FORM_KEYS = ['display', 'features', 'skills', 'tagSkills', 'divisions', 'roles', 'chanceCards', 'rounds', 'brand', 'uiLang', 'calibrationCases', 'registrationOpen', 'scoreCap', 'assignments', 'teamsExtra', 'stagesExtra', 'certificate'];

const advancedStored = camp => ({ ...Object.fromEntries(ADVANCED_FORM_KEYS.filter(k => camp[k] !== undefined).map(k => [k, camp[k]])), display: effectiveDisplay(camp.display), features: effectiveFeatures(camp.features), calibrationCases: camp.calibration.cases, registrationOpen: !!camp.registration.open });

// A form that does not say what it was based on must not silently delete a team that has scores.
function assertNoLostScores(form, camp, nextTeams) {
    if (isPlainObject(form.base) && Array.isArray(form.base.teams)) return;
    const next = new Set(nextTeams.map(t => t && t.id));
    const lost = camp.teams.filter(t => !next.has(t.id) && (t.scoreLogs.length || Object.keys(t.stageScores).length || Object.keys(t.judgeStageScores).length));
    if (lost.length) throw new HttpError(409, `فهرست تیم‌های این فرم قدیمی است و «${lost[0].name}» امتیاز دارد. صفحه را تازه کنید و دوباره تلاش کنید.`);
}

app.post('/setup', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const b = req.body || {};
    const cleanBase = b => ({
        orgName: strOrEmpty(b.orgName, 200),
        title: strOrEmpty(b.title, 200),
        logo: strOrEmpty(b.logo, 2_000_000),
        stages: cleanStages(b.stages || []),
        numLang: b.numLang === 'en' ? 'en' : 'fa',
        dir: b.dir === 'ltr' ? 'ltr' : 'rtl',
        campType: ['simple', 'professional', 'tiered'].includes(b.campType) ? b.campType : 'simple',
        tieredPointsLadder: parseLadder(b.tieredPointsLadder),
        timeScoring: b.timeScoring === 'rank' ? 'rank' : 'seconds',
        fieldJudgingMode: b.fieldJudgingMode === 'restricted' ? 'restricted' : 'free',
        fieldJudgingValues: cleanNumberList(b.fieldJudgingValues, DEFAULT_FIELD_JUDGING_VALUES),
        positiveTags: cleanStringList(b.positiveTags, DEFAULT_POSITIVE_TAGS),
        negativeTags: cleanStringList(b.negativeTags, DEFAULT_NEGATIVE_TAGS)
    });

    const advancedOf = b => Object.fromEntries(ADVANCED_FORM_KEYS.filter(k => b[k] !== undefined).map(k => [k, b[k]]));
    const ownerFor = async () => {
        if (!admin.super) return admin.orgId;
        if (!b.ownerId) return null;
        return (await getOrganizers()).some(o => o.id === b.ownerId) ? b.ownerId : null;
    };

    if (b.campId) {
        const id = requireId(b.campId);
        const ownerId = admin.super && b.ownerId !== undefined ? await ownerFor() : undefined;
        await adminMutate(admin, id, { allowLocked: true }, 'admin_setup', async camp => {
            // Only what this person changed since the form was opened is applied (lib/merge.js).
            const stored = adminState(camp);
            const b = mergeForm(req.body, { ...stored, ...advancedStored(camp) }, ['teams', 'stages', 'users']);
            assertNoLostScores(req.body, camp, b.teams || []);
            const oldNames = new Map(camp.users.filter(u => u.id).map(u => [u.id, u.username]));
            const users = await cleanUsers(b.users, camp.users, await ctx.peopleFor(admin));
            const renames = new Map(users.filter(u => oldNames.has(u.id) && oldNames.get(u.id) !== u.username).map(u => [oldNames.get(u.id), u.username]));
            renameJudges(camp, renames);
            const advancedInput = advancedOf(b);
            const changes = {
                ...cleanBase({ ...b, numLang: b.numLang ?? camp.numLang, dir: b.dir ?? camp.dir }), // not in the superadmin form
                stages: cleanStages(b.stages || [], camp.stages),
                teams: ensurePins(mergeTeams(camp.teams, cleanTeamDefs(b.teams || []))),
                users
            };
            if (renames.size) changes.assignments = camp.assignments;
            if (typeof b.password === 'string' && b.password !== '') changes.password = await hashPassword(requireNewPassword(b.password));
            if (b.notify !== undefined) changes.notify = cleanNotify(b.notify, camp.notify);
            if (ownerId !== undefined) changes.ownerId = ownerId;
            const extra = ctx.applyAdvanced({ ...camp, ...changes, teams: changes.teams, stages: changes.stages }, advancedInput);
            return { changes: { ...changes, ...extra } };
        });
        return res.json({ success: true, campId: id });
    }

    if (typeof b.password !== 'string' || b.password === '') throw new HttpError(400, 'رمز عبور اپراتور الزامی است.');
    const id = requestedCampId(b.customId) || newRandomCampId();
    const teamDefs = cleanTeamDefs(b.teams || []);
    const advancedInput = advancedOf(b);
    const camp = {
        id, ...cleanBase({ ...b, timeScoring: b.timeScoring ?? 'rank' }),
        password: await hashPassword(requireNewPassword(b.password)),
        teams: mergeTeams([], teamDefs),
        users: await cleanUsers(b.users, [], await ctx.peopleFor(admin)),
        locked: 0,
        archived: false,
        closedStages: {},
        stageTieredResults: {},
        ownerId: await ownerFor()
    };
    ensurePins(camp.teams);
    // New camps start from the superadmin's defaults (visible elements, skills).
    const defaults = await getSetting('displayDefaults');
    if (isPlainObject(defaults) && b.display === undefined) camp.display = cleanDisplay(defaults);
    const skills = await getSetting('defaultSkills');
    if (Array.isArray(skills) && skills.length && b.skills === undefined) camp.skills = cleanSkills(skills);
    if (b.notify !== undefined) camp.notify = cleanNotify(b.notify, null);
    Object.assign(camp, ctx.applyAdvanced(parseExtras({ ...camp, teams: camp.teams, stages: camp.stages, calibration: undefined, registration: undefined }), advancedInput));
    await createCampUnique(id, camp);
    res.json({ success: true, campId: id });
}));

// Superadmin form: live check of a custom camp link.
app.get('/superadmin/id_available', route(async (req, res) => {
    await requireAdmin(req);
    const id = String(req.query.id || '').trim();
    if (!CAMP_ID_RE.test(id)) return res.json({ success: true, available: false, reason: 'invalid', message: CAMP_ID_HELP });
    const existing = await store.getCampDoc(id);
    if (!existing) return res.json({ success: true, available: true, reason: null, message: '' });
    const inTrash = !!existing.doc.deletedAt;
    res.json({
        success: true, available: false, reason: inTrash ? 'trash' : 'taken',
        message: inTrash ? 'این لینک متعلق به مسابقه‌ای در سطل زباله است.' : 'این لینک قبلاً برای مسابقه دیگری استفاده شده است.'
    });
}));

// ---------------------------------------------------------------------------
// Camp login (operator / head referee / referee)
// ---------------------------------------------------------------------------
app.post('/login', route(async (req, res) => {
    const { id, password, username, token, link } = req.body || {};
    const fail = msg => res.json({ success: false, message: msg || 'نام کاربری یا رمز عبور اشتباه است یا مسابقه یافت نشد!' });
    if (!isValidId(id)) return fail();

    if (token) {
        // Restore a session after a page reload without storing the password in the browser.
        const camp = await loadCamp(id);
        if (!camp) return fail();
        req.headers['x-auth-token'] = token;
        let user;
        try { user = requireCampUser(req, camp); } catch (e) { return fail('نشست منقضی شده است. لطفاً دوباره وارد شوید.'); }
        return res.json({ success: true, token, ...publicState(camp, 'member'), user: publicUser(user) });
    }

    if (link) {
        // Personal sign-in link (QR card): no typing; the address holds a code only this server can make.
        const succeeded = loginAttempt(req, `link:${id}`);
        const camp = await loadCamp(id);
        const found = camp && ctx.userOfLink(camp, String(link));
        if (!found) return fail('این کارت ورود دیگر معتبر نیست. از برگزارکننده کارت تازه بگیرید یا با نام کاربری و رمز وارد شوید.');
        succeeded();
        return res.json({ success: true, token: campTokenFor(camp, found.user.username, found.secret), ...publicState(camp, 'member'), user: publicUser(found.user) });
    }

    if (!username) return fail('نام کاربری الزامی است!');
    // Per account: one person's wrong passwords do not lock out everyone else on the venue's network.
    const succeeded = loginAttempt(req, `camp:${id}:${String(username).slice(0, 100)}`);

    const camp = await loadCamp(id);
    if (!camp) return fail();
    const found = findCampUser(camp, username);
    if (!(found ? await verifyPassword(password, found.secret) : await verifyDecoy(password))) return fail();
    let result = { camp, user: found.user, secret: found.secret };
    // Upgrade legacy plain-text passwords to hashes on first successful login.
    if (!isHashed(found.secret)) {
        const secret = await hashPassword(password);
        result = await mutateCamp(id, { allowLocked: true }, c => {
            const user = c.users.find(u => u.username === username);
            if (user) { user.password = secret; return { user, secret, changes: { users: c.users } }; }
            return { user: found.user, secret, changes: { password: secret } };
        });
    }
    succeeded();
    res.json({
        success: true,
        token: campTokenFor(result.camp, result.user.username, result.secret),
        ...publicState(result.camp, 'member'),
        user: publicUser(result.user)
    });
}));

app.post('/api/user/profile-pic', route(async (req, res) => {
    const { campId, profilePic } = req.body || {};
    const id = requireId(campId, 'شناسه مسابقه');
    if (typeof profilePic === 'string' && profilePic.length > 500_000) throw new HttpError(413, 'حجم عکس پروفایل بیش از حد مجاز است.');
    const pic = typeof profilePic === 'string' ? await repo.externalize(profilePic) : '';
    await mutateCamp(id, { allowLocked: true }, camp => {
        const me = requireCampUser(req, camp);
        const user = camp.users.find(u => u.username === me.username);
        if (!user) return { changes: { adminProfilePic: pic } }; // built-in "admin" operator
        user.profilePic = pic;
        return { changes: { users: camp.users } };
    });
    res.json({ success: true, profilePic: pic });
}));

// ---------------------------------------------------------------------------
// Public read endpoints (live board, login page)
// ---------------------------------------------------------------------------
app.get('/api', route(async (req, res) => {
    const { id, action } = req.query;
    if (action === 'info') {
        const camp = isValidId(id) ? await loadCamp(id) : null;
        if (!camp) return res.json({ success: false });
        return res.json({ success: true, orgName: camp.orgName || '', title: camp.title || '', logo: camp.logo || '', campType: camp.campType });
    }
    if (action === 'poll') {
        const entry = await loadEntry(requireId(id, 'شناسه مسابقه'));
        if (!entry) throw new HttpError(404, 'مسابقه یافت نشد.');
        // Prepared once per change; unchanged data costs a "304 Not Modified" without a body.
        // Signed-in referees and managers get the member view (messages, assignments, real standings while frozen).
        let view = 'public';
        if (readToken(req)) { try { requireCampUser(req, repo.campOf(entry)); view = 'member'; renewToken(req, res); } catch (e) { /* public */ } }
        const { json, etag } = repo.jsonOf(entry, view);
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Vary', 'X-Auth-Token');
        res.setHeader('ETag', etag);
        if (req.get('If-None-Match') === etag) return res.status(304).end();
        res.type('application/json');
        if (json.length < 1024 || !/\bgzip\b/.test(req.get('Accept-Encoding') || '')) return res.send(json);
        // Compressed once per change, not once per visitor.
        const cached = repo.jsonOf(entry, view);
        cached.gz ||= gzip(json, { level: 6 });
        res.setHeader('Vary', 'X-Auth-Token, Accept-Encoding');
        res.setHeader('Content-Encoding', 'gzip');
        return res.end(await cached.gz);
    }
    if (action === 'stream') {
        requireId(id, 'شناسه مسابقه');
        if (!LIVE_STREAM) return res.status(204).end(); // boards switch to polling
        // Caps on open live-board connections (one per screen) protect memory and sockets.
        const ip = clientIp(req);
        let total = 0;
        for (const set of sseClients.values()) total += set.size;
        if (total >= SSE_MAX_TOTAL) throw new HttpError(503, 'ظرفیت تابلوهای زنده سرور پر است. کمی بعد دوباره تلاش کنید.');
        if ((sseByIp.get(ip) || 0) >= SSE_MAX_PER_IP) throw new HttpError(429, 'تعداد تابلوهای باز از این شبکه بیش از حد مجاز است.');
        const entry = await loadEntry(id);
        if (!entry) throw new HttpError(404, 'مسابقه یافت نشد.');
        sseByIp.set(ip, (sseByIp.get(ip) || 0) + 1);
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        if (!sseClients.has(id)) sseClients.set(id, new Set());
        const clients = sseClients.get(id);
        res.previewOnly = req.query.preview === '1'; // the small board inside the operator panel
        clients.add(res);
        if (!lastSent.has(id)) lastSent.set(id, boardParts(entry));
        // The comment fills proxy buffers, so the first event is not held back.
        res.write(`:${' '.repeat(2048)}\nretry: 3000\ndata: ${repo.jsonOf(entry).json}\n\n`);
        req.on('close', () => {
            const n = (sseByIp.get(ip) || 1) - 1;
            if (n > 0) sseByIp.set(ip, n); else sseByIp.delete(ip);
            clients.delete(res);
            if (clients.size === 0 && sseClients.get(id) === clients) { sseClients.delete(id); lastSent.delete(id); }
        });
        return;
    }
    throw new HttpError(400, 'Invalid action');
}));

// ---------------------------------------------------------------------------
// Camp settings (operator / head referee). Scores are never taken from this payload.
// ---------------------------------------------------------------------------
app.post('/api', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        const b = mergeForm(req.body || {}, publicState(camp, 'member'), ['teams', 'stages']);
        if (b.teams !== undefined) assertNoLostScores(req.body, camp, b.teams);
        const changes = {};
        if (b.teams !== undefined) changes.teams = mergeTeams(camp.teams, cleanTeamDefs(b.teams));
        if (b.stages !== undefined) changes.stages = cleanStages(b.stages, camp.stages);
        if (typeof b.orgName === 'string' && b.orgName) changes.orgName = strOrEmpty(b.orgName, 200);
        if (typeof b.title === 'string') changes.title = strOrEmpty(b.title, 200);
        if (typeof b.logo === 'string') changes.logo = strOrEmpty(b.logo, 2_000_000);
        if (b.numLang !== undefined) changes.numLang = b.numLang === 'en' ? 'en' : 'fa';
        if (b.dir !== undefined) changes.dir = b.dir === 'ltr' ? 'ltr' : 'rtl';
        if (b.fieldJudgingMode !== undefined) changes.fieldJudgingMode = b.fieldJudgingMode === 'restricted' ? 'restricted' : 'free';
        if (b.fieldJudgingValues !== undefined) changes.fieldJudgingValues = cleanNumberList(b.fieldJudgingValues, DEFAULT_FIELD_JUDGING_VALUES);
        if (b.positiveTags !== undefined) changes.positiveTags = cleanStringList(b.positiveTags, DEFAULT_POSITIVE_TAGS);
        if (b.negativeTags !== undefined) changes.negativeTags = cleanStringList(b.negativeTags, DEFAULT_NEGATIVE_TAGS);
        if (b.campType !== undefined) changes.campType = ['simple', 'professional', 'tiered'].includes(b.campType) ? b.campType : camp.campType;
        if (b.timeScoring !== undefined) changes.timeScoring = b.timeScoring === 'rank' ? 'rank' : 'seconds';
        if (b.tieredPointsLadder !== undefined) changes.tieredPointsLadder = parseLadder(b.tieredPointsLadder);
        const details = {};
        if (changes.teams) {
            const before = new Set(camp.teams.map(t => t.id));
            const after = new Set(changes.teams.map(t => t.id));
            details.addedTeams = changes.teams.filter(t => !before.has(t.id)).map(t => t.name);
            details.removedTeams = camp.teams.filter(t => !after.has(t.id)).map(t => t.name);
        }
        return { changes, audit: { user, action: 'settings', details } };
    });
    res.json({ success: true, status: 'success' });
}));

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------
// How long ago an offline score was given, measured by the device itself (its clock may be wrong).
function offlineAge(body) {
    const ms = Number((body || {}).ageMs);
    return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 12 * 3600000) : 0;
}
const badScore = () => new HttpError(400, 'مقدار نمره نامعتبر است.');

app.post('/api/instant', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { teamId, delta, tag, clientLogId, memberId, note, photo } = req.body || {};
    requireId(teamId, 'شناسه تیم');
    if (photo !== undefined && photo !== '' && (typeof photo !== 'string' || photo.length > 700_000 || !photo.startsWith('data:image/'))) {
        throw new HttpError(400, 'عکس نامعتبر یا بیش از حد بزرگ است.');
    }
    const value = Number(delta);
    if (!Number.isFinite(value) || value === 0 || Math.abs(value) > 1_000_000) throw new HttpError(400, 'مقدار امتیاز نامعتبر است.');
    // Offline clients send their own id so a retried request is never counted twice.
    const age = offlineAge(req.body);
    const logId = typeof clientLogId === 'string' && /^log_[A-Za-z0-9_-]{6,40}$/.test(clientLogId)
        ? clientLogId : 'log_' + crypto.randomBytes(6).toString('hex');

    const { team, duplicate } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp);
        const team = camp.teams.find(t => t.id === teamId);
        if (!team) throw new HttpError(404, 'تیم یافت نشد.');
        if (camp.teams.some(t => t.scoreLogs.some(l => l && l.id === logId))) return { team, duplicate: true };
        checkAssignment(camp, user, teamId, null);
        checkScoreCap(camp, user, value);
        if (camp.fieldJudgingMode === 'restricted' && !MANAGER_ROLES.includes(user.role) && !camp.fieldJudgingValues.includes(Math.abs(value))) {
            throw new HttpError(400, 'در این مسابقه فقط مقادیر تعیین‌شده را می‌توان ثبت کرد.');
        }
        const now = Date.now();
        const log = {
            id: logId, type: 'instant', value: round2(value), timestamp: now,
            // Scores given without a connection keep the time they were given (but stay hidden with a frozen table).
            createdAt: Math.max(now - age, camp.frozen ? camp.frozen.at + 1 : 0),
            user: publicUser(user), tag: strOrEmpty(tag, 100)
        };
        if (memberId && features(camp).individual) {
            if (!team.members.some(m => m.id === memberId)) throw new HttpError(404, 'بازیکن در این تیم پیدا نشد.');
            log.memberId = memberId;
        }
        if (typeof note === 'string' && note.trim()) log.note = note.trim().slice(0, 300);
        if (photo) log.photo = photo; // stored as a media file by the cache layer
        team.scoreLogs.push(log);
        recomputeTeamScore(team);
        // Only the new log is written (the camp document is not touched); live boards get the splash from the cache.
        return { team, changes: { teams: camp.teams } };
    });
    if (duplicate) return res.json({ success: true, logId, duplicate: true });
    res.json({ success: true, logId, score: team.score });
}));

app.post('/api/undo_instant', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const logId = requireId((req.body || {}).logId, 'شناسه امتیاز');
    await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp);
        for (const team of camp.teams) {
            const log = team.scoreLogs.find(l => l && l.id === logId && l.type === 'instant');
            if (!log) continue;
            if (user.role === 'referee' && (!log.user || log.user.username !== user.username)) {
                throw new HttpError(403, 'فقط امتیازهای ثبت‌شده توسط خودتان را می‌توانید لغو کنید.');
            }
            log.type = 'cancelled';
            log.timestamp = Date.now();
            log.cancelledBy = user.username;
            recomputeTeamScore(team);
            const own = log.user && log.user.username === user.username;
            return { changes: { teams: camp.teams }, audit: own ? undefined : { user, action: 'score_cancel', details: { team: team.name, value: log.value, judge: displayName(log.user) } } };
        }
        throw new HttpError(404, 'امتیاز مورد نظر یافت نشد یا قبلاً لغو شده است.');
    });
    res.json({ success: true });
}));

function stageName(camp, stageId) {
    const st = camp.stages.find(s => s.id === stageId);
    return st ? st.name : stageId;
}

const features = camp => effectiveFeatures(camp.features);

// Referees split between teams / stages only score their own share (managers are not limited).
function checkAssignment(camp, user, teamId, stageId) {
    if (!features(camp).assignments || MANAGER_ROLES.includes(user.role)) return;
    const a = camp.assignments[user.username];
    if (!a) return;
    if (teamId && a.teams.length && !a.teams.includes(teamId)) throw new HttpError(403, 'این تیم به شما سپرده نشده است.');
    if (stageId && a.stages.length && !a.stages.includes(stageId)) throw new HttpError(403, 'این مرحله به شما سپرده نشده است.');
}

// Optional cap on the instant points a referee can give within one hour (positive and negative together).
function checkScoreCap(camp, user, value) {
    const cap = camp.scoreCap && camp.scoreCap.perHour;
    if (!features(camp).scoreCap || !cap || MANAGER_ROLES.includes(user.role)) return;
    const since = Date.now() - 3600000;
    let used = 0;
    for (const t of camp.teams) for (const l of t.scoreLogs) {
        if (l && l.type === 'instant' && l.user && l.user.username === user.username && (l.createdAt || l.timestamp || 0) > since) used += Math.abs(num(l.value));
    }
    if (used + Math.abs(value) > cap) {
        throw new HttpError(429, `سقف امتیاز شما در یک ساعت (${cap}) پر شده است. ${Math.max(0, round2(cap - used))} امتیاز دیگر می‌توانید ثبت کنید.`);
    }
}

// prev: the judge's earlier entry; correcting it keeps the time it was first recorded.
function judgeEntryFor(user, rawVal, dnfFlag, judgeKey, prev, age = 0) {
    const now = Date.now();
    const isDnf = isDnfValue(rawVal) || !!dnfFlag;
    return {
        judgeKey,
        judgeName: displayName(user),
        judgeRole: user.role,
        judgePhoto: user.profilePic || '',
        score: isDnf ? '-' : round2(num(rawVal)),
        dnf: isDnf,
        timestamp: now,
        firstAt: prev && (prev.firstAt || prev.timestamp) || now - age
    };
}

app.post('/api/judge_stage_score', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { stageId, scores, singleScore, action, targetJudgeKey } = req.body || {};
    requireId(stageId, 'شناسه مرحله');

    const age = offlineAge(req.body);
    const { camp, overridden, waiting } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp);
        const isManager = MANAGER_ROLES.includes(user.role);
        if (!camp.stages.some(s => s.id === stageId)) throw new HttpError(404, 'مرحله یافت نشد.');
        if (camp.closedStages[stageId]) throw new HttpError(409, 'این مرحله بسته شده است. برای ثبت نمره ابتدا آن را بازگشایی کنید.');
        const isTiered = camp.campType === 'tiered';

        if (action === 'delete') {
            if (!isManager) throw new HttpError(403, 'فقط اپراتور یا سرداور می‌تواند نمره داوران را حذف کند.');
            if (!isSafeKey(targetJudgeKey)) throw new HttpError(400, 'شناسه داور نامعتبر است.');
            const onlyTeam = singleScore && singleScore.teamId;
            const affected = [];
            for (const team of camp.teams) {
                if (onlyTeam && team.id !== onlyTeam) continue;
                const map = team.judgeStageScores[stageId];
                if (!map || !map[targetJudgeKey]) continue;
                delete map[targetJudgeKey];
                affected.push(team.name);
                if (!isTiered) { applyJudgesToStage(team, stageId, true); recomputeTeamScore(team); }
            }
            return { changes: { teams: camp.teams }, audit: { user, action: 'judge_score_delete', details: { stage: stageName(camp, stageId), judge: targetJudgeKey, teams: affected } } };
        }

        // Referees always score as themselves; managers may record on behalf of another judge key.
        const judgeKey = isManager && isSafeKey(targetJudgeKey) ? targetJudgeKey : user.username;
        const scoreMap = isPlainObject(scores) ? { ...scores } : (singleScore && singleScore.teamId ? { [singleScore.teamId]: singleScore.score } : {});
        const dnfTeam = singleScore && singleScore.dnf ? singleScore.teamId : null;
        // Multi-criteria judging: the stage value is the weighted sum of the criteria.
        const stage = camp.stages.find(s => s.id === stageId);
        const useCriteria = features(camp).rubric && stage.criteria && stage.criteria.length;
        const breakdowns = {};
        if (useCriteria) {
            const bd = isPlainObject(req.body.breakdown) ? req.body.breakdown : (singleScore && isPlainObject(singleScore.breakdown) ? { [singleScore.teamId]: singleScore.breakdown } : {});
            for (const [tid, map] of Object.entries(bd)) {
                if (!isPlainObject(map) || dnfTeam === tid) continue;
                const clean = {};
                let total = 0;
                for (const c of stage.criteria) {
                    const v = cleanStageScore(map[c.id]);
                    if (v === undefined) continue;
                    if (v === null) throw badScore();
                    clean[c.id] = num(v);
                    total += clean[c.id] * c.weight;
                }
                if (!Object.keys(clean).length) continue; // nothing filled in
                breakdowns[tid] = clean;
                scoreMap[tid] = round2(total);
            }
        }
        const overridden = [], behalf = [];
        let waiting = 0;
        for (const team of camp.teams) {
            const value = dnfTeam === team.id ? '-' : cleanStageScore(scoreMap[team.id]);
            if (value === undefined) continue; // an empty field is not a zero
            if (value === null) throw badScore();
            checkAssignment(camp, user, team.id, stageId);
            if (!isPlainObject(team.judgeStageScores[stageId])) team.judgeStageScores[stageId] = {};
            const map = team.judgeStageScores[stageId];
            const entry = judgeEntryFor(user, value, false, judgeKey, map[judgeKey], age);
            if (judgeKey !== user.username) {
                entry.recordedBy = user.username;
                const target = camp.users.find(u => u.username === judgeKey);
                if (target) Object.assign(entry, { judgeName: displayName(target), judgeRole: target.role, judgePhoto: target.profilePic || '' });
                behalf.push({ team: team.name, value });
            } else if (map[OVERRIDE_KEY]) overridden.push(team.name);
            if (breakdowns[team.id]) entry.criteria = breakdowns[team.id];
            const wait = !isManager && features(camp).approval;
            map[judgeKey] = wait ? asPending(entry, map[judgeKey]) : entry;
            if (map[judgeKey].pending) waiting++;
            // Tiered mode: totals change only when the stage is closed.
            if (!isTiered) { applyJudgesToStage(team, stageId); recomputeTeamScore(team); }
        }
        return { overridden, waiting, changes: { teams: camp.teams }, audit: behalf.length ? { user, action: 'judge_score_behalf', details: { stage: stageName(camp, stageId), judge: judgeKey, changed: behalf } } : undefined };
    });
    // Teams whose value a manager fixed by hand: this score is stored but does not change the result.
    res.json({ success: true, overridden: overridden && overridden.length ? overridden : undefined, waiting: waiting || undefined, teams: publicState(camp, 'member').teams });
}));

// Operator / head referee manual correction of a stage value (score modal).
app.post('/api/stage_scores', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { stageId, scores } = req.body || {};
    requireId(stageId, 'شناسه مرحله');
    if (!isPlainObject(scores)) throw new HttpError(400, 'نمرات نامعتبر است.');
    const { camp } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        if (!camp.stages.some(s => s.id === stageId)) throw new HttpError(404, 'مرحله یافت نشد.');
        if (camp.closedStages[stageId]) throw new HttpError(409, 'این مرحله بسته شده است. برای تغییر ابتدا آن را بازگشایی کنید.');
        const isTiered = camp.campType === 'tiered';
        for (const team of camp.teams) {
            const value = cleanStageScore(scores[team.id]);
            if (value === undefined) continue;
            if (value === null) throw badScore();
            if (!isPlainObject(team.judgeStageScores[stageId])) team.judgeStageScores[stageId] = {};
            const entry = judgeEntryFor(user, value, false, OVERRIDE_KEY);
            entry.judgeName = `${displayName(user)} (اصلاح دستی)`;
            entry.override = true;
            team.judgeStageScores[stageId][OVERRIDE_KEY] = entry;
            if (!isTiered) { applyJudgesToStage(team, stageId); recomputeTeamScore(team); }
        }
        const changed = camp.teams.filter(t => cleanStageScore(scores[t.id]) !== undefined).map(t => ({ team: t.name, value: scores[t.id] }));
        return { changes: { teams: camp.teams }, audit: { user, action: 'stage_scores', details: { stage: stageName(camp, stageId), changed } } };
    });
    res.json({ success: true, teams: publicState(camp, 'member').teams });
}));

// Operator / head referee edits of one team's history (logs modal).
app.post('/api/team_logs', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { teamId, values, removed, stageValues, removedStages } = req.body || {};
    requireId(teamId, 'شناسه تیم');
    const { camp } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        const team = camp.teams.find(t => t.id === teamId);
        if (!team) throw new HttpError(404, 'تیم یافت نشد.');
        const scoreBefore = team.score;
        const ranked = new Set(rankedTimeStages(camp).map(s => s.id));
        if ([...Object.keys(isPlainObject(stageValues) ? stageValues : {}), ...(Array.isArray(removedStages) ? removedStages : [])].some(sid => ranked.has(sid))) {
            throw new HttpError(400, 'امتیاز این مرحله از رتبه زمان حساب می‌شود. برای اصلاح، زمان تیم را در پنجره همان مرحله تغییر دهید.');
        }
        const removedSet = new Set(Array.isArray(removed) ? removed : []);
        team.scoreLogs = team.scoreLogs.filter(l => !(l && removedSet.has(l.id)));
        if (isPlainObject(values)) {
            for (const log of team.scoreLogs) {
                if (!log) continue;
                const v = cleanStageScore(values[log.id]);
                if (v === null) throw badScore();
                if (v !== undefined) log.value = num(v);
            }
        }
        if (isPlainObject(stageValues)) {
            for (const [sId, v] of Object.entries(stageValues)) {
                const value = cleanStageScore(v);
                if (value === null) throw badScore();
                if (isValidId(sId) && value !== undefined) team.stageScores[sId] = value;
            }
        }
        if (Array.isArray(removedStages)) {
            for (const sId of removedStages) delete team.stageScores[sId];
        }
        recomputeTeamScore(team);
        return { changes: { teams: camp.teams }, audit: { user, action: 'team_logs', details: { team: team.name, scoreBefore, scoreAfter: team.score } } };
    });
    res.json({ success: true, teams: publicState(camp, 'member').teams });
}));

// Closing a stage and computing tiered points (قواعد امتیازات پلکانی)
app.post('/api/stage/close_tiered', route(async (req, res) => {
    const { id, stageId, reopen, customLadder, customMultiplier } = req.body || {};
    requireId(id, 'شناسه مسابقه');
    requireId(stageId, 'شناسه مرحله');

    const { camp, payload } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        const stage = camp.stages.find(s => s.id === stageId);
        if (!stage) throw new HttpError(404, 'مرحله یافت نشد.');
        const closedStages = { ...camp.closedStages };
        const stageTieredResults = { ...camp.stageTieredResults };

        if (reopen) {
            delete closedStages[stageId];
            delete stageTieredResults[stageId];
            camp.teams.forEach(t => { delete t.stageScores[stageId]; recomputeTeamScore(t); });
            return {
                changes: { teams: camp.teams, closedStages, stageTieredResults },
                payload: { success: true, reopened: true, closedStages },
                audit: { user, action: 'stage_reopen', details: { stage: stage.name } }
            };
        }

        const waiting = pendingMarks(camp).filter(m => m.stageId === stageId).length;
        if (waiting) throw new HttpError(409, `${waiting} نمره این مرحله هنوز تأیید نشده است. اول آن‌ها را تأیید یا رد کنید.`);
        const ladder = parseLadder(customLadder !== undefined && customLadder !== null ? customLadder : camp.tieredPointsLadder);
        const cm = parseFloat(customMultiplier);
        if (Number.isFinite(cm) && cm > 0) stage.multiplier = cm;
        const sm = parseFloat(stage.multiplier);
        const multiplier = Number.isFinite(sm) && sm > 0 ? sm : 1;

        const results = computeTieredResults(camp.teams, stage, ladder, multiplier);
        const assigned = new Map(results.map(r => [r.teamId, r.assignedScore]));
        camp.teams.forEach(t => {
            t.stageScores[stageId] = assigned.get(t.id) || 0;
            recomputeTeamScore(t);
        });
        closedStages[stageId] = true;
        stageTieredResults[stageId] = { closedAt: Date.now(), ladder, multiplier, results };
        return {
            changes: { teams: camp.teams, stages: camp.stages, closedStages, stageTieredResults },
            payload: { success: true, closed: true, stageId, ladder, multiplier, results, stages: camp.stages, closedStages },
            audit: { user, action: 'stage_close', details: { stage: stage.name, multiplier } }
        };
    });
    if (payload.closed) {
        const st = camp.stages.find(x => x.id === stageId);
        const rows = (camp.stageTieredResults[stageId] || {}).results || [];
        notifyChannels(camp, 'stage_close', notifyHeading(camp, 'stageResults', st ? st.name : '') + '\n' + rows.slice(0, 5).map(r => `${r.rank}. ${r.teamName}: ${r.assignedScore}`).join('\n'));
    }
    res.json({ ...payload, teams: publicState(camp, 'member').teams });
}));

// ---------------------------------------------------------------------------
// Camp management (superadmin)
// ---------------------------------------------------------------------------
function requireNewPassword(pw, username) {
    if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
        throw new HttpError(400, username ? `رمز عبور «${username}» باید حداقل ${MIN_PASSWORD} کاراکتر باشد.` : `رمز عبور جدید باید حداقل ${MIN_PASSWORD} کاراکتر باشد.`);
    }
    return pw;
}

function resetTeamScores(team) {
    team.scoreLogs = [];
    team.records = [];
    team.stageScores = {};
    team.judgeStageScores = {};
    team.score = 0;
}

// Deleting moves the camp to the trash; it can be restored for TRASH_DAYS days.
app.post('/superadmin/camps/:id/delete', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    await adminMutate(admin, id, { allowLocked: true }, 'admin_delete', () => ({ changes: { deletedAt: Date.now() } }));
    res.json({ success: true, trashDays: TRASH_DAYS });
}));

app.get('/superadmin/trash', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const all = await store.listCamps(['orgName', 'title', 'campType', 'deletedAt', 'ownerId']);
    await purgeExpiredTrash(all);
    const limit = Date.now() - TRASH_DAYS * 86400000;
    const camps = all.filter(visibleTo(admin)).filter(c => c.deletedAt && c.deletedAt >= limit)
        .map(c => ({ id: c.id, orgName: c.orgName || '', title: c.title || '', campType: c.campType, deletedAt: c.deletedAt, purgeAt: c.deletedAt + TRASH_DAYS * 86400000 }))
        .sort((a, b) => b.deletedAt - a.deletedAt);
    res.json({ success: true, camps, trashDays: TRASH_DAYS });
}));

app.post('/superadmin/camps/:id/restore', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    await adminMutate(admin, id, { allowLocked: true, allowDeleted: true }, 'admin_restore', camp => {
        if (!camp.deletedAt) throw new HttpError(400, 'این مسابقه در سطل زباله نیست.');
        return { changes: { deletedAt: null } };
    });
    res.json({ success: true });
}));

// Permanent removal (only from the trash).
app.post('/superadmin/camps/:id/purge', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    await withLock(id, async () => {
        const d = await store.getCampDoc(id);
        if (!d || !visibleTo(admin)(d.doc)) throw new HttpError(404, 'مسابقه یافت نشد.');
        if (!d.doc.deletedAt) throw new HttpError(400, 'فقط مسابقه‌های داخل سطل زباله را می‌توان برای همیشه حذف کرد.');
        await repo.purge(id);
        await setSetting('presence:' + id, null);
    });
    res.json({ success: true });
}));

let lastTrashPurge = 0;
async function purgeExpiredTrash(list) {
    if (Date.now() - lastTrashPurge < 3600000) return;
    lastTrashPurge = Date.now();
    const limit = Date.now() - TRASH_DAYS * 86400000;
    for (const c of list || await store.listCamps(['deletedAt'])) {
        if (c.deletedAt && c.deletedAt < limit) {
            await repo.purge(c.id);
            console.log(`[trash] camp ${c.id} permanently deleted after ${TRASH_DAYS} days in the trash`);
        }
    }
}
// Images no camp, template or setting uses any more are removed once they are a week old.
const MEDIA_KEEP_MS = 7 * 86400000;
async function cleanMedia() {
    const limit = Date.now() - MEDIA_KEEP_MS;
    const old = (await store.listMedia()).filter(m => m.createdAt < limit);
    if (!old.length) return 0;
    const used = new Set();
    for (const key of ['systemLogo', 'templates', 'displayDefaults', 'people']) collectMediaNames(await getSetting(key), used);
    for (const id of await allCampIds(store)) {
        const [d, logs] = await Promise.all([store.getCampDoc(id), store.getCampLogs(id)]);
        collectMediaNames([d && d.doc, logs], used);
    }
    const unused = old.filter(m => !used.has(m.name));
    for (const m of unused) await store.deleteMedia(m.name, limit);
    if (unused.length) console.log(`[media] ${unused.length} unused images deleted`);
    return unused.length;
}
setInterval(() => { if (ready) cleanMedia().catch(e => console.error('[media]', e.message)); }, 12 * 3600000).unref();
setTimeout(() => { if (ready) cleanMedia().catch(e => console.error('[media]', e.message)); }, 10 * 60000).unref();
setInterval(() => { if (ready) purgeExpiredTrash().catch(e => console.error('[trash]', e.message)); }, 6 * 3600000).unref();

// ---------------------------------------------------------------------------
// Backups: one camp or everything, as a JSON file that can be imported again (also from the former PHP edition).
// ---------------------------------------------------------------------------
function sendBackup(res, backup, name) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${stamp}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.type('application/json').send(JSON.stringify(backup));
}

app.get('/superadmin/camps/:id/export', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const id = requireId(req.params.id);
    const d = await store.getCampDoc(id);
    if (!d || !visibleTo(admin)(d.doc)) throw new HttpError(404, 'مسابقه یافت نشد.');
    const backup = await buildBackup(store, [id]);
    if (!backup.camps.length) throw new HttpError(404, 'مسابقه یافت نشد.');
    sendBackup(res, backup, `sim-camp-${id}`);
}));

app.get('/superadmin/backup', route(async (req, res) => {
    await requireSuperadmin(req);
    sendBackup(res, await buildBackup(store, await allCampIds(store), { includeSettings: true }), 'sim-camp-backup');
}));

// Restores camps from a backup file. Existing camps are never overwritten: a camp whose link is
// taken is imported under a new link.
app.post('/superadmin/import', route(async (req, res) => {
    const admin = await requireAdmin(req);
    res.json({ success: true, ...await importBackup(req.body || {}, admin) });
}));

async function importBackup(b, admin) {
    const orgIds = new Set((await getOrganizers()).map(o => o.id));
    if (b.format !== BACKUP_FORMAT || !Array.isArray(b.camps)) throw new HttpError(400, 'این فایل، فایل پشتیبان سیم‌کمپ نیست.');
    // Images first, so the camps can refer to them.
    let mediaCount = 0;
    for (const [name, data] of Object.entries(isPlainObject(b.media) ? b.media : {})) {
        if (!MEDIA_NAME_RE.test(name) || typeof data !== 'string') continue;
        const buf = Buffer.from(data, 'base64');
        if (mediaNameFor(buf, name.split('.').pop()) !== name) continue; // corrupted
        await store.putMedia(name, buf, MEDIA_TYPES[name.split('.').pop()]);
        mediaCount++;
    }
    const imported = [];
    let foreignPasswords = false;
    for (const raw of b.camps) {
        if (!isPlainObject(raw) || !Array.isArray(raw.teams)) continue;
        const camp = parseCamp({ ...raw });
        delete camp.deletedAt;
        delete camp.rev;
        delete camp.clientKey; // report links are not carried over
        delete camp.linkSalt;
        camp.ownerId = admin.super ? (orgIds.has(raw.ownerId) ? raw.ownerId : null) : admin.orgId;
        // Password hashes of the former PHP edition (bcrypt) cannot be checked here.
        const secrets = [camp.password, ...camp.users.map(u => u.password)].filter(Boolean);
        if (secrets.some(h => /^\$2[aby]\$/.test(h))) foreignPasswords = true;
        let id = CAMP_ID_RE.test(String(raw.id || '')) ? raw.id : newRandomCampId();
        for (let i = 0; ; i++) {
            try {
                await repo.create(id, { ...camp, id });
                break;
            } catch (e) {
                if (e instanceof TooLargeError) throw tooLarge();
                if (!(e instanceof ExistsError) || i > 5) throw e;
                id = `${String(raw.id || 'camp').slice(0, 50)}-${crypto.randomBytes(3).toString('hex')}`;
            }
        }
        imported.push({ id, originalId: raw.id || null, title: camp.title || '' });
    }
    if (admin.super && isPlainObject(b.settings) && typeof b.settings.systemLogo === 'string' && b.settings.systemLogo && !(await getSetting('systemLogo'))) {
        const stored = await repo.externalize(b.settings.systemLogo);
        await setSetting('systemLogo', stored);
        systemLogoCache = { value: stored, until: Date.now() + 30000 };
    }
    // The people list comes back only where there is none yet (a new installation).
    if (admin.super && isPlainObject(b.settings) && Array.isArray(b.settings.people) && !(await getSetting('people'))) {
        await setSetting('people', b.settings.people.filter(p => isPlainObject(p) && isValidId(p.id) && typeof p.username === 'string' && typeof p.password === 'string').map(p => ({ ...p, ownerId: orgIds.has(p.ownerId) ? p.ownerId : null })));
    }
    return { imported, media: mediaCount, foreignPasswords };
}

app.post('/superadmin/camps/:id/duplicate', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const src = await loadCampOr404(requireId(req.params.id));
    assertCampAccess(admin, src);
    const newId = requestedCampId((req.body || {}).customId) || newRandomCampId();
    const title = typeof (req.body || {}).title === 'string' && req.body.title.trim() ? strOrEmpty(req.body.title.trim(), 200) : `${src.title || ''} (کپی)`;
    const teams = src.teams.map(t => {
        const copy = { ...t, pin: '' };
        resetTeamScores(copy);
        return copy;
    });
    ensurePins(teams);
    // The definition and feature settings are copied; scores and everything that happened are not.
    const camp = {
        id: newId, orgName: src.orgName || '', title, logo: src.logo || '', password: src.password || '',
        teams, stages: src.stages, users: src.users, numLang: src.numLang, dir: src.dir, campType: src.campType,
        tieredPointsLadder: src.tieredPointsLadder, timeScoring: src.timeScoring || 'rank', fieldJudgingMode: src.fieldJudgingMode, fieldJudgingValues: src.fieldJudgingValues,
        positiveTags: src.positiveTags, negativeTags: src.negativeTags,
        locked: 0, archived: false, closedStages: {}, stageTieredResults: {}, auditLog: [], announcement: null, activeStageId: null,
        display: src.display, features: src.features, skills: src.skills, tagSkills: src.tagSkills, divisions: src.divisions, roles: src.roles,
        assignments: src.assignments, scoreCap: src.scoreCap, chanceCards: src.chanceCards, brand: src.brand, uiLang: src.uiLang,
        notify: src.notify, certificate: src.certificate,
        rounds: src.rounds.map(r => ({ ...r, status: 'draft', revealed: false, applied: false })),
        calibration: { cases: src.calibration.cases.map(c => ({ ...c, open: false })), scores: {} },
        registration: { open: false, requests: [], decided: [] },
        ownerId: src.ownerId || null
    };
    await createCampUnique(newId, camp);
    res.json({ success: true, campId: newId });
}));

app.post('/superadmin/password', route(async (req, res) => {
    await requireSuperadmin(req);
    const { currentPassword, newPassword } = req.body || {};
    if (!await verifyPassword(currentPassword, superadminHash)) throw new HttpError(400, 'رمز عبور فعلی اشتباه است.');
    superadminHash = await hashPassword(requireNewPassword(newPassword));
    await setSetting('superadmin_password_custom', superadminHash);
    // The fingerprint changed, so hand back a fresh token for this browser.
    res.json({ success: true, token: createToken({ t: 'sa', pv: fingerprint(superadminHash) }, SESSION_SECRET) });
}));

// ---------------------------------------------------------------------------
// Passwords of camp users
// ---------------------------------------------------------------------------
app.post('/api/user/password', route(async (req, res) => {
    const { campId, currentPassword, newPassword } = req.body || {};
    const id = requireId(campId, 'شناسه مسابقه');
    requireNewPassword(newPassword);
    const { username, secret } = await mutateCamp(id, { allowLocked: true }, async camp => {
        const me = requireCampUser(req, camp);
        const found = findCampUser(camp, me.username);
        if (!await verifyPassword(currentPassword, found.secret)) throw new HttpError(400, 'رمز عبور فعلی اشتباه است.');
        const hash = await hashPassword(newPassword);
        const user = camp.users.find(u => u.username === me.username);
        if (user) {
            user.password = hash;
            return { username: me.username, secret: hash, changes: { users: camp.users }, audit: { user: me, action: 'password_change', details: {} } };
        }
        return { username: me.username, secret: hash, changes: { password: hash }, audit: { user: me, action: 'password_change', details: {} } };
    });
    res.json({ success: true, token: createToken({ t: 'camp', campId: id, username, pv: fingerprint(secret) }, SESSION_SECRET) });
}));

// Operators may reset head referees' and referees' passwords; head referees may reset referees'.
app.post('/api/users/reset_password', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { username, newPassword } = req.body || {};
    requireNewPassword(newPassword);
    const newHash = await hashPassword(newPassword); // outside the camp lock
    await mutateCamp(id, { allowLocked: true }, camp => {
        const me = requireCampUser(req, camp, MANAGER_ROLES);
        const target = camp.users.find(u => u.username === username);
        if (!target) throw new HttpError(404, 'کاربر یافت نشد.');
        const allowed = me.role === 'operator' ? ['head_referee', 'referee'] : ['referee'];
        if (!allowed.includes(target.role)) throw new HttpError(403, 'شما اجازه تغییر رمز این کاربر را ندارید.');
        target.password = newHash;
        return { changes: { users: camp.users }, audit: { user: me, action: 'password_reset', details: { target: displayName(target) } } };
    });
    res.json({ success: true });
}));

// Users a manager may manage (no credentials).
app.get('/api/users', route(async (req, res) => {
    const camp = await loadCampOr404(requireId(req.query.id, 'شناسه مسابقه'));
    const me = requireCampUser(req, camp, MANAGER_ROLES);
    const allowed = me.role === 'operator' ? ['head_referee', 'referee'] : ['referee'];
    res.json({ success: true, users: camp.users.map(publicUser).map(u => ({ ...u, canReset: allowed.includes(u.role) })) });
}));

// ---------------------------------------------------------------------------
// Resets, live board control and audit log
// ---------------------------------------------------------------------------
app.post('/api/stage/reset', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const stageId = requireId((req.body || {}).stageId, 'شناسه مرحله');
    const { camp } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        if (!camp.stages.some(s => s.id === stageId)) throw new HttpError(404, 'مرحله یافت نشد.');
        const closedStages = { ...camp.closedStages };
        const stageTieredResults = { ...camp.stageTieredResults };
        delete closedStages[stageId];
        delete stageTieredResults[stageId];
        camp.teams.forEach(t => {
            delete t.judgeStageScores[stageId];
            delete t.stageScores[stageId];
            recomputeTeamScore(t);
        });
        return {
            changes: { teams: camp.teams, closedStages, stageTieredResults },
            audit: { user, action: 'stage_reset', details: { stage: stageName(camp, stageId) } }
        };
    });
    res.json({ success: true, teams: publicState(camp, 'member').teams });
}));

app.post('/api/scores/reset', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    if ((req.body || {}).confirm !== 'RESET') throw new HttpError(400, 'تأیید بازنشانی دریافت نشد.');
    const { camp } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, ['operator']);
        camp.teams.forEach(resetTeamScores);
        return {
            changes: {
                teams: camp.teams, closedStages: {}, stageTieredResults: {}, announcement: null,
                // Everything that happened during the competition starts over too.
                decisions: {}, rounds: camp.rounds.map(r => ({ ...r, status: 'draft', revealed: false, applied: false })),
                appeals: [], moments: [], messages: [], judgeMessage: null, bracket: null, lastChance: null, frozen: null, ceremony: null, timer: null
            },
            audit: { user, action: 'scores_reset', details: {} }
        };
    });
    res.json({ success: true, teams: publicState(camp, 'member').teams });
}));

// Which stage is running now, and the final-results announcement on the live board.
app.post('/api/board', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const b = req.body || {};
    await mutateCamp(id, { allowLocked: true }, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        const changes = {};
        if (b.activeStageId !== undefined) {
            if (b.activeStageId !== null && !camp.stages.some(s => s.id === b.activeStageId)) throw new HttpError(404, 'مرحله یافت نشد.');
            changes.activeStageId = b.activeStageId;
        }
        if (b.announcement === 'show') changes.announcement = { active: true, at: Date.now() };
        if (b.announcement === 'hide') changes.announcement = null;
        return { changes, audit: { user, action: 'board', details: { activeStage: changes.activeStageId !== undefined ? (changes.activeStageId ? stageName(camp, changes.activeStageId) : null) : undefined, announcement: b.announcement } } };
    });
    res.json({ success: true });
}));

// Ends the competition: locks scoring and (optionally) starts the results announcement.
app.post('/api/finish', route(async (req, res) => {
    const id = requireId(req.query.id, 'شناسه مسابقه');
    const { camp } = await mutateCamp(id, {}, camp => {
        const user = requireCampUser(req, camp, MANAGER_ROLES);
        const waiting = pendingMarks(camp).length;
        if (waiting) throw new HttpError(409, `${waiting} نمره هنوز تأیید نشده است. اول آن‌ها را تأیید یا رد کنید.`);
        const changes = { locked: 1, lockedBy: 'finish' };
        if ((req.body || {}).announce) changes.announcement = { active: true, at: Date.now() };
        return { changes, audit: { user, action: 'finish', details: {} } };
    });
    notifyChannels(camp, 'finish', notifyHeading(camp, 'finalResults') + '\n' + standingsText(camp));
    res.json({ success: true });
}));

app.get('/api/audit', route(async (req, res) => {
    const camp = await loadCampOr404(requireId(req.query.id, 'شناسه مسابقه'));
    requireCampUser(req, camp, MANAGER_ROLES);
    res.json({ success: true, entries: [...camp.auditLog].reverse().map(({ undo, ...e }) => ({ ...e, canUndo: !!undo && !e.undone && (!isLocked(camp) || e.action === 'finish') && !('users' in undo.fields) && !('password' in undo.fields) })) });
}));

// ---------------------------------------------------------------------------
// Superadmin: defaults for new camps, templates, organizers, leagues
// ---------------------------------------------------------------------------
app.get('/superadmin/settings', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const [displayDefaults, defaultSkills] = await Promise.all([getSetting('displayDefaults'), getSetting('defaultSkills')]);
    res.json({
        success: true, role: admin.super ? 'superadmin' : 'organizer',
        displayDefaults: effectiveDisplay(displayDefaults), presets: DISPLAY_PRESETS,
        defaultSkills: Array.isArray(defaultSkills) && defaultSkills.length ? defaultSkills : DEFAULT_SKILLS,
        displayKeys: DISPLAY_KEYS, featureKeys: FEATURE_KEYS, tagPacks: TAG_PACKS, defaultTagSkills: DEFAULT_TAG_SKILLS
    });
}));

app.post('/superadmin/settings', route(async (req, res) => {
    await requireSuperadmin(req);
    const b = req.body || {};
    if (b.displayDefaults !== undefined) await setSetting('displayDefaults', cleanDisplay(b.displayDefaults));
    if (b.defaultSkills !== undefined) await setSetting('defaultSkills', cleanSkills(b.defaultSkills));
    res.json({ success: true });
}));

async function storedTemplates() {
    const t = await getSetting('templates');
    return Array.isArray(t) ? t : [];
}

app.get('/superadmin/templates', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const own = (await storedTemplates()).filter(t => admin.super || !t.ownerId || t.ownerId === admin.orgId);
    res.json({ success: true, templates: [...BUILTIN_TEMPLATES, ...own] });
}));

app.post('/superadmin/templates', route(async (req, res) => {
    const admin = await requireAdmin(req);
    const b = req.body || {};
    let list = await storedTemplates();
    if (b.op === 'delete') {
        const t = list.find(x => x.id === b.id);
        if (!t || (!admin.super && t.ownerId !== admin.orgId)) throw new HttpError(404, 'قالب یافت نشد.');
        list = list.filter(x => x.id !== b.id);
    } else {
        const camp = await loadCampOr404(requireId(b.campId, 'شناسه مسابقه'));
        assertCampAccess(admin, camp);
        const name = strOrEmpty(b.name, 100).trim() || camp.title || 'قالب';
        if (list.length >= 100) throw new HttpError(409, 'تعداد قالب‌ها به حداکثر رسیده است؛ چند قالب قدیمی را حذف کنید.');
        const data = templateFromCamp(camp);
        if (JSON.stringify(data).length > 400_000) throw new HttpError(413, 'این مسابقه برای ذخیره به‌عنوان قالب بیش از حد بزرگ است.');
        list = [...list, { id: 'tpl_' + crypto.randomBytes(5).toString('hex'), name, createdAt: Date.now(), ownerId: admin.super ? null : admin.orgId, data }];
    }
    await setSetting('templates', list);
    res.json({ success: true });
}));

app.get('/superadmin/organizers', route(async (req, res) => {
    await requireSuperadmin(req);
    const list = await getOrganizers(true);
    res.json({ success: true, organizers: list.map(o => ({ id: o.id, username: o.username, name: o.name || '', disabled: !!o.disabled })) });
}));

app.post('/superadmin/organizers', route(async (req, res) => {
    await requireSuperadmin(req);
    const b = req.body || {};
    let list = [...await getOrganizers(true)];
    if (b.op === 'delete') {
        list = list.filter(o => o.id !== b.id);
    } else {
        const username = strOrEmpty(b.username, 60).trim();
        if (!/^[A-Za-z0-9_.@-]{3,60}$/.test(username)) throw new HttpError(400, 'نام کاربری برگزارکننده باید ۳ تا ۶۰ حرف انگلیسی، عدد یا . _ - @ باشد.');
        const existing = list.find(o => o.id === b.id);
        if (list.some(o => o.username === username && o.id !== b.id)) throw new HttpError(409, 'این نام کاربری قبلاً استفاده شده است.');
        let password = existing ? existing.password : null;
        if (typeof b.password === 'string' && b.password !== '') password = await hashPassword(requireNewPassword(b.password));
        if (!password) throw new HttpError(400, 'رمز عبور برگزارکننده الزامی است.');
        const org = { id: existing ? existing.id : 'org_' + crypto.randomBytes(5).toString('hex'), username, name: strOrEmpty(b.name, 100), password, disabled: !!b.disabled };
        list = existing ? list.map(o => (o.id === org.id ? org : o)) : [...list, org];
    }
    await saveOrganizers(list);
    res.json({ success: true });
}));

// An organizer changes their own password.
app.post('/superadmin/org_password', route(async (req, res) => {
    const admin = await requireAdmin(req);
    if (admin.super) throw new HttpError(400, 'برای سوپرادمین از «تنظیمات» استفاده کنید.');
    const { currentPassword, newPassword } = req.body || {};
    const list = [...await getOrganizers(true)];
    const org = list.find(o => o.id === admin.orgId);
    if (!await verifyPassword(currentPassword, org.password)) throw new HttpError(400, 'رمز عبور فعلی اشتباه است.');
    org.password = await hashPassword(requireNewPassword(newPassword));
    await saveOrganizers(list);
    res.json({ success: true, token: createToken({ t: 'org', oid: org.id, pv: fingerprint(org.password) }, SESSION_SECRET) });
}));

async function storedLeagues() {
    const l = await getSetting('leagues');
    return Array.isArray(l) ? l : [];
}

app.get('/superadmin/leagues', route(async (req, res) => {
    await requireSuperadmin(req);
    res.json({ success: true, leagues: await storedLeagues() });
}));

app.post('/superadmin/leagues', route(async (req, res) => {
    await requireSuperadmin(req);
    const ids = new Set((await store.listCamps(['deletedAt'])).map(c => c.id));
    await setSetting('leagues', cleanLeagues((req.body || {}).leagues, ids));
    res.json({ success: true });
}));

// Public standings of a league (several camps added up; teams are matched by name).
app.get('/api/league', route(async (req, res) => {
    const league = (await storedLeagues()).find(l => l.id === req.query.id);
    if (!league) throw new HttpError(404, 'لیگ یافت نشد.');
    const camps = [];
    const rows = new Map();
    for (const cid of league.campIds) {
        const camp = await loadCamp(cid);
        if (!camp) continue;
        camps.push({ id: camp.id, title: camp.title || '', orgName: camp.orgName || '' });
        const sorted = [...(camp.frozen ? frozenTeams(camp) : camp.teams)].sort((a, b) => b.score - a.score);
        let rank = 0;
        sorted.forEach((t, i) => {
            if (i === 0 || t.score !== sorted[i - 1].score) rank = i + 1;
            const key = (t.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
            if (!key) return;
            const value = league.mode === 'score' ? t.score : (league.rankPoints[rank - 1] || 0);
            const row = rows.get(key) || { name: t.name, color: t.color || '', total: 0, played: 0, perCamp: {}, best: null };
            row.total = round2(row.total + value);
            row.played++;
            row.perCamp[camp.id] = { value, rank };
            row.best = row.best === null ? rank : Math.min(row.best, rank);
            rows.set(key, row);
        });
    }
    const list = [...rows.values()].sort((a, b) => b.total - a.total || a.best - b.best);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ success: true, league: { id: league.id, name: league.name, mode: league.mode, rankPoints: league.rankPoints }, camps, rows: list });
}));

const ctx = {
    route, HttpError, requireId, mutateCamp, loadCamp, loadCampOr404, requireCampUser, requireAdmin, assertCampAccess,
    MANAGER_ROLES, clientIp, verifyClientKey, isLocked, publicState, getSetting, setSetting, findCampUser, adminMutate, visibleTo, requireSuperadmin,
    requireNewPassword, importBackup, loginAttempt, store, repo, fingerprint, envInt, ROLES,
    boardsOpen: id => screensOf(sseClients.get(id)), openBoards: () => [...sseClients].map(([id, set]) => [id, screensOf(set)]).filter(([, n]) => n),
    newKey, safeEqual: (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); },
    hmac: text => crypto.createHmac('sha256', SESSION_SECRET).update(text),
    backupDir: process.env.BACKUP_DIR || path.join(__dirname, 'backups'), appDir: process.env.APP_DATA_DIR || __dirname,
    setSuperadminPassword: async pw => {
        superadminHash = await hashPassword(pw);
        await setSetting('superadmin_password_custom', superadminHash);
        await setSetting('superadmin_totp', null);
    },
    notify: (camp, event, text) => notifyChannels(camp, event, text || standingsText(camp))
};
registerFeatureRoutes(app, ctx);
registerCrewRoutes(app, ctx);
registerAdminRoutes(app, ctx);

// Body parser errors (too large / invalid JSON) as JSON instead of an HTML error page.
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err && err.type === 'entity.too.large') {
        return res.status(413).json({ success: false, error: 'حجم اطلاعات ارسالی بیش از حد مجاز است. تصاویر کوچک‌تر انتخاب کنید.', message: 'حجم اطلاعات ارسالی بیش از حد مجاز است. تصاویر کوچک‌تر انتخاب کنید.' });
    }
    if (err && err.type === 'entity.parse.failed') {
        return res.status(400).json({ success: false, error: 'اطلاعات ارسالی معتبر نیست.', message: 'اطلاعات ارسالی معتبر نیست.' });
    }
    console.error(err);
    res.status(500).json({ success: false, error: 'خطای داخلی سرور', message: 'خطای داخلی سرور' });
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// An unexpected exception leaves the process in an unknown state: log it and exit so the
// process manager (cPanel / pm2 / systemd) starts a clean instance.
process.on('uncaughtException', err => {
    console.error('Uncaught exception, exiting:', err);
    process.exit(1);
});

// Keeps retrying until the database answers, instead of crashing at boot.
async function startWithRetry() {
    let delay = 2000;
    for (;;) {
        try {
            await initSecurity();
            lastStartupError = null;
            console.log('✅ Ready');
            return;
        } catch (e) {
            lastStartupError = e.message;
            console.error(`Startup: database not reachable (${e.message}); retrying in ${delay / 1000} s`);
            await new Promise(r => setTimeout(r, delay));
            delay = Math.min(delay * 2, 30000);
        }
    }
}

export { app, initSecurity, cleanMedia };

if (process.env.NODE_ENV !== 'test') {
    const configErrors = validateConfig();
    if (configErrors.length) {
        console.error('❌ Configuration error:\n - ' + configErrors.join('\n - '));
        process.exit(1);
    }
    configWarnings().forEach(w => console.warn('⚠️  ' + w));
    if (trustProxyError) console.warn('⚠️  ' + trustProxyError);
    const onListening = () => console.log(`Server running on port ${PORT}`);
    const server = typeof PORT === 'number' ? app.listen(PORT, '0.0.0.0', onListening) : app.listen(PORT, onListening);
    startup = startWithRetry();

    // Nightly backup to ./backups (outside the public folder); AUTO_BACKUP=0 turns it off.
    if (process.env.AUTO_BACKUP !== '0' && adapterName !== 'memory') {
        const backup = () => {
            if (ready) autoBackup(store, ctx.backupDir, envInt('AUTO_BACKUP_KEEP', 14))
                .then(file => file && console.log(`Backup written: ${file}`), e => console.error('Automatic backup failed:', e.message));
        };
        setTimeout(backup, 60000).unref();
        setInterval(backup, 20 * 60000).unref();
    }

    // Graceful shutdown: stop accepting requests, close live boards (they reconnect), then exit.
    let stopping = false;
    const shutdown = signal => {
        if (stopping) return;
        stopping = true;
        console.log(`${signal} received, shutting down…`);
        server.close(() => process.exit(0));
        for (const set of sseClients.values()) for (const res of set) { try { res.end(); } catch (e) { /* ignore */ } }
        setTimeout(() => process.exit(0), 10000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}
