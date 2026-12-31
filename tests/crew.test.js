// The people of a camp at work: sign-in cards, messages, presence, approval, bulk points, turns, registration
// tracking, the people list, backups on the server and the forgotten superadmin password (in-memory adapter).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simcamp-crew-'));
Object.assign(process.env, { NODE_ENV: 'test', DB_ADAPTER: 'memory', SUPERADMIN_PASS: 'crew-pass', BROADCAST_MS: '50', BACKUP_DIR: path.join(dir, 'backups'), APP_DATA_DIR: dir });
const { app, initSecurity } = await import('../server.js');
const { rotationTurns, readiness } = await import('../lib/crew.js');

let server, base;
before(async () => {
    await initSecurity();
    server = app.listen(0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function call(method, url, body, token) {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Auth-Token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, json, text };
}
let saPass = 'crew-pass';
const superadmin = async () => (await call('POST', '/superadmin/login', { password: saPass })).json.token;

async function newCamp(extra = {}) {
    const sa = await superadmin();
    const r = await call('POST', '/setup', {
        orgName: 'Org', title: 'T', password: 'operpass', campType: 'professional',
        teams: ['One', 'Two', 'Three'].map((name, i) => ({ id: 't_' + (i + 1), name, color: ['#ff0000', '#00ff00', '#0000ff'][i], members: [{ id: 'm_' + i, name: 'Ali Rezaei' }, { id: 'n_' + i, name: 'Sara Karimi' }] })),
        stages: [{ id: 's_1', name: 'S1', unit: 'points' }, { id: 's_2', name: 'S2', unit: 'points' }],
        users: [
            { id: 'u_h', username: 'head', password: 'headpass', role: 'head_referee', firstName: 'H' },
            { id: 'u_1', username: 'ref1', password: 'refpass', role: 'referee', firstName: 'R', lastName: 'One' },
            { id: 'u_2', username: 'ref2', password: 'refpass', role: 'referee', firstName: 'R', lastName: 'Two' }
        ], ...extra
    }, sa);
    assert.equal(r.json.success, true, r.text);
    const id = r.json.campId;
    const tok = async (username, password) => (await call('POST', '/login', { id, username, password })).json.token;
    const c = { id, sa, op: await tok('admin', 'operpass'), head: await tok('head', 'headpass'), r1: await tok('ref1', 'refpass'), r2: await tok('ref2', 'refpass') };
    c.poll = async t => (await call('GET', `/api?action=poll&id=${id}`, undefined, t)).json;
    c.post = (p, body, t = c.op) => call('POST', `${p}?id=${id}`, body, t);
    c.get = (p, t = c.op) => call('GET', `${p}?id=${id}`, undefined, t);
    c.ok = async (p, body, t) => { const x = await c.post(p, body, t); assert.equal(x.status, 200, x.text); return x.json; };
    return c;
}
const teamOf = (s, id = 't_1') => s.teams.find(t => t.id === id);

test('sign-in cards: only for roles below, and useless after a new password or new cards', async () => {
    const c = await newCamp();
    const list = (await c.get('/api/links')).json.users;
    assert.deepEqual(list.map(u => u.username), ['head', 'ref1', 'ref2']);
    assert.deepEqual((await c.get('/api/links', c.head)).json.users.map(u => u.username), ['ref1', 'ref2']);
    assert.equal((await c.get('/api/links', c.r1)).status, 403);
    assert.ok((await call('GET', `/superadmin/camps/${c.id}/links`, undefined, c.sa)).json.users.some(u => u.username === 'admin'));
    const sign = link => call('POST', '/login', { id: c.id, link }).then(r => r.json);
    const link = list[1].link;
    const me = await sign(link);
    assert.deepEqual([me.success, me.user.username], [true, 'ref1']);
    assert.equal((await c.post('/api/instant', { teamId: 't_1', delta: 5 }, me.token)).status, 200);
    assert.equal((await sign(link.replace('u_1', 'u_2'))).success, false, 'the code belongs to one person');
    assert.equal((await sign(link.slice(0, -1) + (link.endsWith('A') ? 'B' : 'A'))).success, false);
    await c.ok('/api/users/reset_password', { username: 'ref1', newPassword: 'newpass1' });
    assert.equal((await sign(link)).success, false, 'a new password ends the old card');
    assert.equal((await sign(list[2].link)).success, true);
    await c.ok('/api/links/renew', {});
    assert.equal((await sign(list[2].link)).success, false, 'new cards end all old ones');
    const pub = await c.poll();
    assert.ok(!('linkSalt' in pub) && !('messages' in pub) && !('linkSalt' in await c.poll(c.op)));
});

test('messages: personal, seen, answered', async () => {
    const c = await newCamp();
    await c.ok('/api/messages', { op: 'send', text: 'Gate 2', to: ['ref1'] });
    assert.equal((await c.poll(c.r2)).messagesAt > 0, true, 'only that there is something new');
    assert.deepEqual((await c.get('/api/messages', c.r2)).json.messages, []);
    let [m] = (await c.get('/api/messages', c.r1)).json.messages;
    assert.deepEqual([m.text, m.unread, m.mine], ['Gate 2', true, false]);
    assert.ok(!m.seen && !m.by.username);
    await c.ok('/api/messages', { op: 'seen', ids: [m.id] }, c.r1);
    assert.equal((await c.get('/api/messages', c.r1)).json.messages[0].unread, false);
    assert.ok((await c.get('/api/messages')).json.messages[0].seen.ref1);
    await c.ok('/api/messages', { op: 'reply', messageId: m.id, text: 'On my way' }, c.r1);
    const mine = (await c.get('/api/messages')).json.messages[0];
    assert.deepEqual([mine.unread, mine.replies[0].text], [true, 'On my way']);
    assert.equal((await c.post('/api/messages', { op: 'reply', messageId: m.id, text: 'x' }, c.r2)).status, 404);
    // A referee writes to the managers; the other referee does not see it.
    await c.ok('/api/messages', { op: 'send', text: 'Need water', to: ['ref2'] }, c.r1);
    assert.equal((await c.get('/api/messages', c.r2)).json.messages.length, 0);
    assert.equal((await c.get('/api/messages', c.head)).json.messages.length, 2);
    // To everyone: also on the strip; one referee's answer is not shown to the other.
    await c.ok('/api/live', { action: 'message', text: 'Lunch' });
    assert.equal((await c.poll(c.r2)).judgeMessage.text, 'Lunch');
    const all = (await c.get('/api/messages', c.r2)).json.messages[0];
    await c.ok('/api/messages', { op: 'reply', messageId: all.id, text: 'ok' }, c.r2);
    assert.equal((await c.get('/api/messages', c.r1)).json.messages.at(-1).replies.length, 0);
    await c.ok('/api/advanced', { display: { judgeMessages: false } });
    assert.equal((await c.post('/api/messages', { op: 'send', text: 'x', to: ['ref1'] })).status, 409);
});

test('presence: who is connected, without touching the camp', async () => {
    const c = await newCamp();
    const before = (await fetch(`${base}/api?action=poll&id=${c.id}`)).headers.get('etag');
    await c.ok('/api/ping', { battery: 42, queued: 3 }, c.r1);
    const users = (await c.get('/api/presence')).json.users;
    const r1 = users.find(u => u.username === 'ref1');
    assert.deepEqual([r1.online, r1.battery, r1.queued, users.find(u => u.username === 'ref2').online], [true, 42, 3, false]);
    assert.equal((await c.get('/api/presence', c.r1)).status, 403);
    assert.equal((await c.post('/api/ping', {}, 'bad')).status, 401);
    assert.equal((await fetch(`${base}/api?action=poll&id=${c.id}`)).headers.get('etag'), before);
});

test('the same points for several teams, once, and undone together', async () => {
    const c = await newCamp();
    const b = { teamIds: ['t_1', 't_3', 'nope'], delta: 10, tag: 'نظم', clientId: 'abcdef12' };
    await c.ok('/api/instant_bulk', b);
    const r = await c.ok('/api/instant_bulk', b); // sent again after a lost answer
    assert.deepEqual(r.teams.map(t => t.score), [10, 0, 10]);
    assert.equal((await c.post('/api/instant_bulk', { ...b, clientId: 'zzzzzz99' }, c.r1)).status, 403);
    const entry = (await c.get('/api/audit')).json.entries[0];
    assert.deepEqual([entry.action, entry.canUndo], ['score_bulk', true]);
    await c.ok('/api/undo', { auditId: entry.id });
    assert.deepEqual((await c.poll()).teams.map(t => t.score), [0, 0, 0]);
});

test('approval: a mark counts and shows only after a manager approved it', async () => {
    const c = await newCamp({ features: { approval: true } });
    const mark = (score, t = c.r1) => c.ok('/api/judge_stage_score', { stageId: 's_1', singleScore: { teamId: 't_1', score } }, t);
    assert.equal((await mark(12)).waiting, 1);
    let pub = await c.poll();
    assert.deepEqual([teamOf(pub).score, Object.keys(teamOf(pub).judgeStageScores.s_1)], [0, []]);
    assert.equal(teamOf(await c.poll(c.op)).judgeStageScores.s_1.ref1.pending, true);
    assert.equal((await c.post('/api/finish', {})).status, 409, 'nothing may be lost at the end');
    assert.equal((await c.post('/api/approve', { all: true }, c.r1)).status, 403);
    assert.equal((await c.post('/api/approve', { items: [{ teamId: 't_1', stageId: 's_1', judgeKey: 'ref1', score: 99 }] })).status, 409, 'the value seen must be the value approved');
    await c.ok('/api/approve', { items: [{ teamId: 't_1', stageId: 's_1', judgeKey: 'ref1', score: 12 }] }, c.head);
    assert.equal(teamOf(await c.poll()).score, 12);
    assert.equal((await mark(12)).waiting, undefined, 'the approved value again');
    await mark(20);
    await mark(25);
    pub = await c.poll();
    assert.deepEqual([teamOf(pub).score, teamOf(pub).judgeStageScores.s_1.j1.score], [12, 12], 'the approved value stays until the new one is approved');
    await c.ok('/api/approve', { items: [{ teamId: 't_1', stageId: 's_1', judgeKey: 'ref1' }], approve: false, reason: 'Check again' });
    assert.equal(teamOf(await c.poll(c.op)).judgeStageScores.s_1.ref1.score, 12);
    assert.match((await c.get('/api/messages', c.r1)).json.messages.at(-1).text, /Check again/);
    // Managers are not checked; switching the step off counts what still waits.
    await mark(30);
    await c.ok('/api/judge_stage_score', { stageId: 's_2', singleScore: { teamId: 't_1', score: 3 } }, c.head);
    assert.equal(teamOf(await c.poll()).score, 15);
    await c.ok('/api/advanced', { features: {} });
    assert.equal(teamOf(await c.poll()).score, 33);
});

test('approval in tiered camps: a stage cannot close over waiting marks', async () => {
    const c = await newCamp({ campType: 'tiered', tieredPointsLadder: [100, 50], features: { approval: true } });
    await c.ok('/api/judge_stage_score', { stageId: 's_1', scores: { t_1: 5, t_2: 9 } }, c.r1);
    const close = () => call('POST', '/api/stage/close_tiered', { id: c.id, stageId: 's_1' }, c.op);
    assert.equal((await close()).status, 409);
    await c.ok('/api/approve', { all: true });
    assert.equal((await close()).status, 200);
    assert.deepEqual((await c.poll()).teams.map(t => t.score), [50, 100, 0]);
});

test('appeals: teams file them, and an accepted one corrects the mark in the same step', async () => {
    const c = await newCamp({ features: { appeals: true } });
    const pin = (await c.get('/api/manage')).json.teams[0].pin;
    const team = b => c.post('/api/team', { teamId: 't_1', pin, ...b });
    assert.equal((await team({ op: 'appeal', text: 'x' })).status, 409, 'off until switched on');
    await c.ok('/api/advanced', { features: { appeals: true, teamAppeals: true } });
    await c.ok('/api/judge_stage_score', { stageId: 's_1', singleScore: { teamId: 't_1', score: 7 } }, c.r1);
    for (const text of ['a', 'b', 'c']) assert.equal((await team({ op: 'appeal', text, stageId: 's_1' })).status, 200);
    assert.equal((await team({ op: 'appeal', text: 'd' })).status, 429);
    const [a, b2, c2] = (await c.poll(c.op)).appeals;
    assert.deepEqual([a.by.role, a.by.name], ['team', 'One']);
    await c.ok('/api/appeal/resolve', { appealId: a.id, status: 'accepted', resolution: 'Right', stageValue: 9 });
    assert.equal(teamOf(await c.poll()).score, 9);
    await c.ok('/api/appeal/resolve', { appealId: b2.id, status: 'accepted', points: -2 });
    assert.equal(teamOf(await c.poll()).score, 7);
    assert.equal((await c.post('/api/appeal/resolve', { appealId: c2.id, status: 'accepted', stageValue: 'abc' })).status, 400);
    const seen = (await team({ op: 'view' })).json.appeals;
    assert.deepEqual(seen.map(x => x.status), ['open', 'accepted', 'accepted']);
    assert.equal(seen[2].resolution, 'Right');
});

test('peer vote with personal codes: nobody votes in another name', async () => {
    const c = await newCamp({ features: { peerReview: true } });
    const pin = (await c.get('/api/manage')).json.teams[0].pin;
    const codes = (await c.get('/api/links')).json.teams[0].members;
    assert.match(codes[0].code, /^\d{4}$/);
    const vote = extra => c.post('/api/team', { teamId: 't_1', pin, op: 'feedback', from: 'm_0', ratings: { n_0: { teamwork: 5 } }, ...extra });
    await c.ok('/api/peer', { open: 'general' });
    assert.equal((await vote()).status, 200, 'without codes, as before');
    await c.ok('/api/peer', { open: 'general', codes: true });
    assert.equal((await vote()).status, 401);
    assert.equal((await vote({ code: codes[1].code === codes[0].code ? '0000' : codes[1].code })).status, 401);
    assert.equal((await vote({ code: codes[0].code })).status, 200);
});

test('registration: the team learns the answer, with its link and code', async () => {
    const c = await newCamp({ features: { registration: true }, registrationOpen: true });
    const send = async name => (await c.post('/api/register', { name, members: ['A'], contact: '0912' })).json.key;
    const status = async key => (await call('GET', `/api/register/status?id=${c.id}&key=${key}`)).json;
    const [k1, k2] = [await send('Falcons'), await send('Lions')];
    assert.equal((await status(k1)).status, 'waiting');
    assert.equal((await call('GET', `/api/register/status?id=${c.id}&key=`)).status, 404);
    const rq = (await c.get('/api/manage')).json.registration.requests;
    const r = await c.ok('/api/register/review', { requestId: rq[0].id, approve: true });
    await c.ok('/api/register/review', { requestId: rq[1].id, approve: false, reason: 'Full' });
    const s = await status(k1);
    assert.deepEqual([s.status, s.team.pin], ['approved', r.team.pin]);
    assert.deepEqual([(await status(k2)).status, (await status(k2)).reason], ['rejected', 'Full']);
    assert.deepEqual((await c.poll()).registration, { open: true });
});

test('turn plan: every team visits every stage once and is never in two places', async () => {
    for (const [n, stages, groupSize] of [[6, 3, 1], [3, 5, 1], [7, 3, 2], [4, 4, 1]]) {
        const teamIds = Array.from({ length: n }, (_, i) => 't' + i), stageIds = Array.from({ length: stages }, (_, i) => 's' + i);
        const turns = rotationTurns({ teamIds, stageIds, startAt: 1000, durationMin: 10, gapMin: 5, groupSize });
        const visits = turns.flatMap(t => t.teamIds.map(id => id + t.stageId)), at = turns.flatMap(t => t.teamIds.map(id => id + '@' + t.at));
        assert.equal(new Set(visits).size, n * stages);
        assert.equal(visits.length, n * stages);
        assert.equal(new Set(at).size, at.length, 'one place at a time');
    }
    const c = await newCamp();
    const { turns } = await c.ok('/api/turns', { op: 'plan', startAt: Date.now(), durationMin: 20 });
    assert.equal(turns.length, 6);
    await c.ok('/api/turns', { op: 'save', turns: [...turns, { at: Date.now(), teamIds: ['gone'] }] });
    assert.equal((await c.poll()).turns.length, 6);
    assert.equal((await c.post('/api/turns', { op: 'plan', startAt: 'x', durationMin: 5 })).status, 400);
    assert.equal((await c.post('/api/turns', { op: 'save', turns: [] }, c.r1)).status, 403);
});

test('readiness: names what is missing', async () => {
    const c = await newCamp({ features: { assignments: true }, assignments: { ref1: { teams: ['t_1'], stages: [] }, ref2: { teams: ['t_2'], stages: [] } } });
    const checks = (await c.get('/api/ready')).json.checks;
    const uncovered = checks.find(x => x.level === 'bad');
    assert.equal(uncovered.text, 'Three');
    assert.ok(checks.some(x => x.go === 'judges' && /R One/.test(x.text)));
    assert.ok((await call('GET', `/superadmin/camps/${c.id}/ready`, undefined, c.sa)).json.checks.length > checks.length - 1);
    const now = Date.now(), at = { at: now };
    const good = readiness({ id: 'x', campType: 'professional', features: {}, teams: [{ id: 'a' }, { id: 'b' }], stages: [{ id: 's' }], users: [{ username: 'r', role: 'referee' }], assignments: {}, appeals: [], registration: { requests: [] } }, { presence: { r: at }, boards: 1, backupAt: now });
    assert.deepEqual(good.filter(x => x.level !== 'ok'), []);
});

test('people list: chosen into a camp with their password; organizers have their own', async () => {
    const sa = await superadmin();
    const save = (person, t = sa) => call('POST', '/superadmin/people', { op: 'save', person }, t);
    assert.equal((await save({ username: 'bank1', firstName: 'B' })).status, 400, 'needs a password');
    const list = (await save({ username: 'bank1', firstName: 'B', password: 'bankpass', role: 'referee' })).json.people;
    assert.ok(!JSON.stringify(list).includes('scrypt') && !('password' in list[0]));
    const c = await newCamp({ users: [{ id: 'u_9', username: 'bank1', personId: list[0].id, role: 'referee', firstName: 'B' }] });
    assert.equal((await call('POST', '/login', { id: c.id, username: 'bank1', password: 'bankpass' })).json.success, true);
    await call('POST', '/superadmin/organizers', { op: 'save', username: 'orgb', password: 'orgpass1' }, sa);
    const org = (await call('POST', '/superadmin/login', { username: 'orgb', password: 'orgpass1' })).json.token;
    assert.deepEqual((await call('GET', '/superadmin/people', undefined, org)).json.people, []);
    const stolen = await call('POST', '/setup', { orgName: 'O', title: 'X', password: 'operpass', teams: [{ id: 'a', name: 'A' }], stages: [], users: [{ username: 'bank1', personId: list[0].id }] }, org);
    assert.equal(stolen.status, 400, 'not from another owner\'s list');
    const c2 = await newCamp();
    assert.equal((await call('POST', '/superadmin/people', { op: 'import', campId: c2.id }, sa)).json.added, 3);
    assert.equal((await call('POST', '/superadmin/people', { op: 'import', campId: c2.id }, org)).status, 404);
});

test('backups on the server: made, listed, downloaded, restored', async () => {
    const c = await newCamp();
    assert.equal((await call('GET', '/superadmin/backups', undefined, c.op)).status, 401);
    const { files } = (await call('POST', '/superadmin/backups', { op: 'now' }, c.sa)).json;
    const name = files[0].name;
    const down = await call('GET', '/superadmin/backups/' + name, undefined, c.sa);
    assert.ok(down.json.camps.some(x => x.id === c.id));
    assert.equal((await call('GET', '/superadmin/backups/..%2F..%2Fpackage.json', undefined, c.sa)).status, 404);
    assert.ok((await call('POST', '/superadmin/backups', { op: 'list', name }, c.sa)).json.camps.length >= 1);
    const r = (await call('POST', '/superadmin/backups', { op: 'restore', name, ids: [c.id] }, c.sa)).json;
    assert.equal(r.imported.length, 1);
    assert.notEqual(r.imported[0].id, c.id, 'the existing camp is not touched');
});

test('first page: only camps that asked for it are listed', async () => {
    const a = await newCamp({ title: 'Shown', features: { listed: true } });
    await newCamp({ title: 'Hidden' });
    const { camps } = (await call('GET', '/api/public_camps')).json;
    assert.deepEqual(camps.map(c => c.id), [a.id]);
    assert.deepEqual(Object.keys(camps[0]).sort(), ['finished', 'id', 'logo', 'orgName', 'register', 'teams', 'title']);
});

test('forgotten superadmin password: a file next to the app sets a new one, once', async () => {
    const file = path.join(dir, 'reset-password.txt');
    fs.writeFileSync(file, 'abc');
    assert.match((await call('POST', '/superadmin/login', { password: 'abc' })).json.message, /reset-password/);
    fs.writeFileSync(file, '\uFEFFbrand-new-1\r\n');
    assert.equal((await call('POST', '/superadmin/login', { password: 'brand-new-1' })).json.success, true);
    assert.equal(fs.existsSync(file), false);
    assert.equal((await call('POST', '/superadmin/login', { password: 'crew-pass' })).json.success, false);
    saPass = 'brand-new-1';
});
