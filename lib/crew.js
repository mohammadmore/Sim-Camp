// Working with the people of a camp: marks waiting for approval, disagreement between referees,
// messages, the turn plan of the teams, and the "is everything ready?" check.
// Side-effect free, so it can be tested without a server.
import crypto from 'crypto';
import {
    isPlainObject, isValidId, applyJudgesToStage, recomputeTeamScore, displayName
} from './campLogic.js';
import { effectiveFeatures } from './features.js';

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const rid = p => p + '_' + crypto.randomBytes(5).toString('hex');

// ---------------------------------------------------------------------------
// Marks that wait for approval (feature "approval")
// ---------------------------------------------------------------------------
/** The entry to store for a referee's mark. prev: what the referee had there before. */
export function asPending(entry, prev) {
    const approved = isPlainObject(prev) ? (prev.pending ? prev.prev || null : prev) : null;
    // The same value as the approved one changes nothing, so nobody has to look at it again.
    if (approved && String(approved.score) === String(entry.score)) return approved;
    const { prev: _p, pending: _q, ...base } = approved || {};
    return { ...entry, pending: true, ...(approved ? { prev: base } : {}) };
}

export function pendingMarks(camp) {
    const out = [];
    for (const t of camp.teams) for (const [stageId, map] of Object.entries(t.judgeStageScores || {})) {
        for (const [key, e] of Object.entries(map || {})) if (e && e.pending) out.push({ teamId: t.id, stageId, judgeKey: key, judgeName: e.judgeName || key, score: e.score, prev: e.prev ? e.prev.score : null, at: e.timestamp || 0 });
    }
    return out.sort((a, b) => a.at - b.at);
}

/** Approves or rejects one mark in place. Returns false when it is not waiting. */
export function decideMark(camp, { teamId, stageId, judgeKey }, approve, by) {
    const team = camp.teams.find(t => t.id === teamId);
    const map = team && team.judgeStageScores[stageId];
    const e = map && Object.hasOwn(map, judgeKey) ? map[judgeKey] : null;
    if (!e || !e.pending) return false;
    const { pending, prev, ...entry } = e;
    if (approve) map[judgeKey] = { ...entry, approvedBy: by, approvedAt: Date.now() };
    else if (prev) map[judgeKey] = prev;
    else delete map[judgeKey];
    if (camp.campType !== 'tiered') { applyJudgesToStage(team, stageId); recomputeTeamScore(team); }
    return true;
}

/** Marks as everyone else sees them: waiting ones are left out (or show the last approved value). */
export function withoutPending(judgeStageScores) {
    const out = {};
    for (const [sid, map] of Object.entries(judgeStageScores || {})) {
        out[sid] = {};
        for (const [k, e] of Object.entries(map || {})) {
            if (!e || !e.pending) out[sid][k] = e;
            else if (e.prev) out[sid][k] = e.prev;
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Messages between managers and referees
// ---------------------------------------------------------------------------
export const MESSAGES_KEPT = 60;
export const TO_MANAGERS = '@managers';
const isManager = role => role === 'operator' || role === 'head_referee';

export function canSeeMessage(m, user) {
    return !m.to || m.by.username === user.username || m.to.includes(user.username) || isManager(user.role);
}

/** A message as one person sees it: answers of other referees and who has read it are for the managers. */
export function messageFor(m, user) {
    const manager = isManager(user.role);
    const replies = (m.replies || []).filter(r => manager || r.username === user.username || (m.to && r.manager));
    const last = Math.max(m.by.username === user.username ? 0 : m.at, ...replies.filter(r => r.username !== user.username).map(r => r.at));
    return {
        id: m.id, text: m.text, at: m.at, by: { name: m.by.name, role: m.by.role, ...(manager ? { username: m.by.username } : {}) }, mine: m.by.username === user.username,
        to: manager ? m.to : (m.to ? [] : null), replies: replies.map(r => ({ text: r.text, at: r.at, name: r.name, mine: r.username === user.username, ...(manager ? { username: r.username } : {}) })),
        unread: last > ((m.seen || {})[user.username] || 0), ...(manager ? { seen: m.seen || {} } : {})
    };
}

export function newMessage(user, text, to) {
    return { id: rid('ms'), at: Date.now(), text, by: { username: user.username, name: displayName(user), role: user.role }, to: to && to.length ? to : null, seen: {}, replies: [] };
}

// ---------------------------------------------------------------------------
// Turn plan: which team is where, and when
// ---------------------------------------------------------------------------
export const TURNS_MAX = 600;

export function cleanTurns(list, camp) {
    if (!Array.isArray(list)) return [];
    const teams = new Set(camp.teams.map(t => t.id)), stages = new Set(camp.stages.map(s => s.id));
    return list.slice(0, TURNS_MAX).map(t => {
        const at = Number(t && t.at), d = parseInt(t && t.durationMin, 10);
        return {
            id: isValidId(t && t.id) ? t.id : rid('tn'), at: Number.isFinite(at) && at > 0 ? Math.round(at) : 0,
            durationMin: d > 0 && d <= 1440 ? d : null, stageId: stages.has(t && t.stageId) ? t.stageId : null,
            teamIds: [...new Set((Array.isArray(t && t.teamIds) ? t.teamIds : []).filter(id => teams.has(id)))], place: str(t && t.place, 80)
        };
    }).filter(t => t.at && (t.teamIds.length || t.stageId)).sort((a, b) => a.at - b.at);
}

/** Every group of teams visits every stage once; stages run side by side, and nobody is in two places. */
export function rotationTurns({ teamIds, stageIds, startAt, durationMin, gapMin = 0, groupSize = 1, places = {} }) {
    const groups = [];
    for (let i = 0; i < teamIds.length; i += groupSize) groups.push(teamIds.slice(i, i + groupSize));
    const rounds = Math.max(groups.length, stageIds.length), out = [];
    for (let r = 0; r < rounds; r++) {
        stageIds.forEach((sid, s) => {
            const g = groups[(r + rounds - s) % rounds];
            if (g) out.push({ id: rid('tn'), at: startAt + r * (durationMin + gapMin) * 60000, durationMin, stageId: sid, teamIds: g, place: str(places[sid], 80) });
        });
    }
    return out;
}

// ---------------------------------------------------------------------------
// "Is everything ready?": what is missing before the competition starts
// ---------------------------------------------------------------------------
// facts: { presence: {username: {at}}, boards, backupAt, listedBackups }
export function readiness(camp, facts = {}, now = Date.now()) {
    const f = effectiveFeatures(camp.features);
    const out = [];
    const add = (level, title, text = '', go = '') => out.push({ level, title, text, go });
    const presence = facts.presence || {};
    const online = u => presence[u] && now - presence[u].at < 90000;
    const names = list => list.slice(0, 6).join('، ') + (list.length > 6 ? ' …' : '');

    if (camp.locked === true || camp.locked === 1 || camp.locked === '1') add('bad', 'مسابقه قفل است', 'تا باز نشود هیچ امتیازی ثبت نمی‌شود.');
    if (camp.teams.length < 2) add('bad', 'تیم‌ها کامل نیستند', 'دست‌کم دو تیم لازم است.', 'settings');
    else add('ok', 'تیم‌ها', `${camp.teams.length} تیم`);
    const noMembers = camp.teams.filter(t => !(t.members || []).length);
    if ((f.individual || f.peerReview || f.roles) && noMembers.length) add('warn', 'نام بازیکن‌ها وارد نشده است', names(noMembers.map(t => t.name)), 'advanced');
    if (!camp.stages.length) add('bad', 'مرحله‌ای تعریف نشده است', '', 'settings');
    else add('ok', 'مراحل', `${camp.stages.length} مرحله`);
    if (f.rubric) {
        const none = camp.stages.filter(s => !(s.criteria || []).length);
        if (none.length) add('warn', 'داوری چندمعیاره روشن است ولی این مراحل معیار ندارند', names(none.map(s => s.name)), 'advanced');
    }

    const refs = camp.users.filter(u => u.role !== 'operator');
    if (!refs.length) add(camp.campType === 'simple' ? 'ok' : 'bad', 'داورها', camp.campType === 'simple' ? 'در مسابقه ساده، اپراتور خودش امتیاز می‌دهد.' : 'هنوز داوری تعریف نشده است.');
    else {
        const never = refs.filter(u => !presence[u.username]), off = refs.filter(u => presence[u.username] && !online(u.username));
        if (never.length) add('warn', 'این داورها هنوز وارد نشده‌اند', names(never.map(displayName)), 'judges');
        if (off.length) add('warn', 'این داورها الان وصل نیستند', names(off.map(displayName)), 'judges');
        if (!never.length && !off.length) add('ok', 'داورها', `هر ${refs.length} نفر وصل هستند`);
    }
    if (f.assignments) {
        const judges = camp.users.filter(u => u.role === 'referee');
        const open = kind => judges.some(u => !(camp.assignments[u.username] && camp.assignments[u.username][kind].length));
        const covered = kind => new Set(judges.flatMap(u => (camp.assignments[u.username] || { [kind]: [] })[kind]));
        const freeTeams = open('teams') ? [] : camp.teams.filter(t => !covered('teams').has(t.id));
        const freeStages = open('stages') ? [] : camp.stages.filter(s => !covered('stages').has(s.id));
        if (freeTeams.length) add('bad', 'این تیم‌ها به هیچ داوری سپرده نشده‌اند', names(freeTeams.map(t => t.name)), 'advanced');
        if (freeStages.length) add('bad', 'این مراحل به هیچ داوری سپرده نشده‌اند', names(freeStages.map(s => s.name)), 'advanced');
        if (!freeTeams.length && !freeStages.length) add('ok', 'تقسیم داورها', 'همه تیم‌ها و مراحل داور دارند');
    }
    if (facts.boards) add('ok', 'تابلوی زنده', `${facts.boards} نمایشگر وصل است`);
    else add('warn', 'تابلوی زنده روی هیچ نمایشگری باز نیست', 'لینک تابلو را روی نمایشگر سالن باز کنید.', 'board');
    const waiting = camp.registration.requests.length;
    if (f.registration && waiting) add('warn', 'ثبت‌نام‌های بررسی‌نشده', `${waiting} درخواست`, 'registrations');
    if (f.registration && camp.registration.open) add('warn', 'فرم ثبت‌نام هنوز باز است', 'پیش از شروع مسابقه آن را ببندید.', 'advanced');
    const pending = pendingMarks(camp).length, appeals = camp.appeals.filter(a => a.status === 'open').length;
    if (pending) add('warn', 'نمره‌های منتظر تأیید', `${pending} نمره`, 'review');
    if (appeals) add('warn', 'اعتراض‌های باز', `${appeals} اعتراض`, 'appeals');
    if (camp.frozen) add('warn', 'جدول برای تماشاگران مخفی است', 'امتیازهای تازه روی تابلو دیده نمی‌شوند.');
    if (camp.teams.some(t => (t.scoreLogs || []).length || Object.keys(t.stageScores || {}).length)) add('warn', 'امتیاز ثبت شده است', 'اگر آزمایشی بوده، پیش از شروع از «مدیریت مسابقه ← بازنشانی» پاکش کنید.', 'reset');
    if (facts.backupAt === undefined) { /* not known here */ }
    else if (!facts.backupAt) add('warn', 'هنوز پشتیبان خودکاری ساخته نشده است');
    else if (now - facts.backupAt > 3 * 86400000) add('warn', 'آخرین پشتیبان قدیمی است', `${Math.floor((now - facts.backupAt) / 86400000)} روز پیش`);
    else add('ok', 'پشتیبان خودکار', 'تازه است');
    return out;
}
