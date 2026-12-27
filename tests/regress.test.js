// One test per bug found in the deep scan, so none of them comes back (in-memory adapter).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

Object.assign(process.env, { NODE_ENV: 'test', DB_ADAPTER: 'memory', SUPERADMIN_PASS: 'regress-pass', BROADCAST_MS: '50', TRUST_PROXY: '', BASE_PATH: '/camp' });
const { app, initSecurity, cleanMedia } = await import('../server.js');
const { totpCode } = await import('../lib/auth.js');
const { mergeForm } = await import('../lib/merge.js');

let server, base;
before(async () => {
    await initSecurity();
    server = app.listen(0);
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

async function call(method, path, body, token) {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Auth-Token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
}
const superadmin = async () => (await call('POST', '/superadmin/login', { password: 'regress-pass' })).json.token;

async function newCamp(extra = {}) {
    const sa = await superadmin();
    const r = await call('POST', '/setup', {
        orgName: 'Org', title: 'T', password: 'operpass', campType: 'simple',
        teams: [{ id: 't_1', name: 'One', color: '#ff0000' }, { id: 't_2', name: 'Two', color: '#00ff00' }],
        stages: [{ id: 's_1', name: 'S1', unit: 'points' }, { id: 's_t', name: 'Time', unit: 'time', timeOrder: 'asc' }],
        users: [
            { id: 'u_h', username: 'head', password: 'headpass', role: 'head_referee', firstName: 'H', lastName: 'Ead' },
            { id: 'u_1', username: 'ref1', password: 'refpass', role: 'referee', firstName: 'R', lastName: 'One' },
            { id: 'u_2', username: 'ref2', password: 'refpass', role: 'referee' }
        ], ...extra
    }, sa);
    assert.equal(r.json.success, true, r.text);
    const id = r.json.campId;
    const tok = async (username, password) => (await call('POST', '/login', { id, username, password })).json.token;
    return { id, sa, tok, op: await tok('admin', 'operpass'), head: await tok('head', 'headpass'), r1: await tok('ref1', 'refpass'), r2: await tok('ref2', 'refpass'), poll: async t => (await call('GET', `/api?action=poll&id=${id}`, undefined, t)).json };
}
const teamOf = (s, id = 't_1') => s.teams.find(t => t.id === id);

test('blank stage fields are not zeros; unreadable values are refused', async () => {
    const c = await newCamp();
    const r = await call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_1', scores: { t_1: 12, t_2: '' } }, c.r1);
    assert.equal(r.json.success, true);
    const s = await c.poll(c.op);
    assert.equal(teamOf(s).stageScores.s_1, 12);
    assert.equal(teamOf(s, 't_2').stageScores.s_1, undefined);
    assert.equal((await call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_1', scores: { t_1: 'abc' } }, c.r1)).status, 400);
    assert.equal(teamOf(await c.poll(c.op)).stageScores.s_1, 12);
});

test('a referee who corrects a time keeps the priority of being first', async () => {
    const c = await newCamp({ campType: 'tiered', tieredPointsLadder: [500, 400] });
    const send = async (tok, scores) => { await call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_t', scores }, tok); await new Promise(r => setTimeout(r, 5)); };
    await send(c.r1, { t_1: 40, t_2: 50 });
    await send(c.r2, { t_1: 99 });
    await send(c.r1, { t_1: 41 }); // 41 counts, not the later 99 of the other referee
    const r = await call('POST', `/api/stage/close_tiered`, { id: c.id, stageId: 's_t' }, c.op);
    assert.equal(r.status, 200, r.text);
    const s = await c.poll(c.op);
    assert.deepEqual([teamOf(s).score, teamOf(s, 't_2').score], [500, 400]);
});

test('a referee is told when a manual correction outranks the new score', async () => {
    const c = await newCamp();
    await call('POST', `/api/stage_scores?id=${c.id}`, { stageId: 's_1', scores: { t_1: 50 } }, c.op);
    const r = await call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_1', scores: { t_1: 7 } }, c.r1);
    assert.deepEqual(r.json.overridden, ['One']);
});

test('two settings forms open at once: neither deletes nor overwrites the other', async () => {
    const c = await newCamp();
    const st = await c.poll(c.op);
    const def = t => ({ id: t.id, name: t.name, color: t.color, image: '', happyImage: '', sadImage: '' });
    const baseForm = { teams: st.teams.map(def), stages: st.stages, title: st.title, numLang: 'fa' };
    // Head referee adds a team and scores it, after the operator opened the form.
    await call('POST', `/api?id=${c.id}`, { ...baseForm, teams: [...baseForm.teams, { id: 't_3', name: 'Three', color: '#0000ff' }], base: baseForm }, c.head);
    await call('POST', `/api/instant?id=${c.id}`, { teamId: 't_3', delta: 9 }, c.r1);
    const r = await call('POST', `/api?id=${c.id}`, { ...baseForm, title: 'Renamed', teams: baseForm.teams.map(t => (t.id === 't_1' ? { ...t, name: 'First' } : t)), base: baseForm }, c.op);
    assert.equal(r.status, 200, r.text);
    const now = await c.poll(c.op);
    assert.equal(now.title, 'Renamed');
    assert.deepEqual(now.teams.map(t => t.name), ['First', 'Two', 'Three']);
    assert.equal(teamOf(now, 't_3').score, 9);
    // A client that does not say what its form was based on cannot drop a scored team silently.
    assert.equal((await call('POST', `/api?id=${c.id}`, { teams: baseForm.teams }, c.op)).status, 409);
});

test('superadmin form: merges with the operator\'s work and keeps digits and direction', async () => {
    const c = await newCamp();
    await call('POST', `/api?id=${c.id}`, { numLang: 'en', dir: 'ltr' }, c.op);
    const camp = (await call('GET', `/superadmin/camps/${c.id}`, undefined, c.sa)).json.camp;
    const form = { orgName: camp.orgName, title: camp.title, teams: camp.teams.map(t => ({ id: t.id, name: t.name, color: t.color })), stages: camp.stages, users: camp.users };
    await call('POST', `/api?id=${c.id}`, { title: 'By operator' }, c.op);
    const r = await call('POST', '/setup', { campId: c.id, ...form, orgName: 'New org', base: form }, c.sa);
    assert.equal(r.json.success, true, r.text);
    const s = await c.poll(c.op);
    assert.deepEqual([s.orgName, s.title, s.numLang, s.dir], ['New org', 'By operator', 'en', 'ltr']);
    assert.ok(await c.tok('ref1', 'refpass'), 'passwords survive');
});

test('mergeForm: deleted by one, edited by another', () => {
    const base = { teams: [{ id: 'a', n: 1 }, { id: 'b', n: 1 }] };
    const out = mergeForm({ teams: [{ id: 'a', n: 2 }], base }, { teams: [{ id: 'a', n: 1, x: 5 }, { id: 'b', n: 1 }, { id: 'c', n: 1 }] }, ['teams']);
    assert.deepEqual(out.teams, [{ id: 'a', n: 2, x: 5 }, { id: 'c', n: 1 }]);
});

test('undo cannot bring back users or passwords, nor change a locked camp', async () => {
    const c = await newCamp();
    await call('POST', `/api/users/reset_password?id=${c.id}`, { username: 'head', newPassword: 'changed1' }, c.op);
    const head = await c.tok('head', 'changed1');
    const list = async t => (await call('GET', `/api/audit?id=${c.id}`, undefined, t)).json.entries;
    const pw = (await list(head)).find(e => e.action === 'password_reset');
    assert.ok(!pw.canUndo);
    assert.notEqual((await call('POST', `/api/undo?id=${c.id}`, { auditId: pw.id }, head)).status, 200);
    await call('POST', `/api/stage_scores?id=${c.id}`, { stageId: 's_1', scores: { t_1: 5 } }, c.op);
    const edit = (await list(c.op)).find(e => e.action === 'stage_scores');
    await call('POST', `/superadmin/camps/${c.id}/lock`, { locked: true }, c.sa);
    assert.notEqual((await call('POST', `/api/undo?id=${c.id}`, { auditId: edit.id }, c.op)).status, 200);
    assert.equal(teamOf(await c.poll(c.op)).stageScores.s_1, 5);
});

test('superadmin actions are in the camp history', async () => {
    const c = await newCamp();
    await call('POST', `/superadmin/camps/${c.id}/lock`, { locked: true }, c.sa);
    await call('POST', `/superadmin/camps/${c.id}/lock`, { locked: false }, c.sa);
    const actions = (await call('GET', `/api/audit?id=${c.id}`, undefined, c.op)).json.entries.map(e => e.action);
    assert.ok(actions.includes('admin_lock') && actions.includes('admin_unlock'), actions.join());
});

test('restricted values are enforced by the server; managers stay free', async () => {
    const c = await newCamp({ fieldJudgingMode: 'restricted', fieldJudgingValues: [5, 10] });
    const go = (t, delta) => call('POST', `/api/instant?id=${c.id}`, { teamId: 't_1', delta }, t);
    assert.equal((await go(c.r1, 7)).status, 400);
    assert.equal((await go(c.r1, -5)).status, 200);
    assert.equal((await go(c.op, 7)).status, 200);
});

test('offline scores keep the time they were given', async () => {
    const c = await newCamp();
    await call('POST', `/api/instant?id=${c.id}`, { teamId: 't_1', delta: 3, ageMs: 600000 }, c.r1);
    const log = teamOf(await c.poll(c.op)).scoreLogs[0];
    assert.ok(Math.abs(Date.now() - log.createdAt - 600000) < 5000);
});

test('the public sees neither usernames nor full names', async () => {
    const c = await newCamp({ teamsExtra: { t_1: { members: [{ id: 'm_1', name: 'Sara Karimi' }] } } });
    await call('POST', `/api/instant?id=${c.id}`, { teamId: 't_1', delta: 3 }, c.r1);
    await call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_1', scores: { t_1: 3 } }, c.r1);
    const pub = await call('GET', `/api?action=poll&id=${c.id}`);
    assert.ok(!pub.text.includes('ref1'));
    assert.ok(!pub.text.includes('Karimi'));
    assert.ok((await call('GET', `/api?action=poll&id=${c.id}`, undefined, c.op)).text.includes('Karimi'));
});

test('one account\'s wrong passwords do not lock out the others on the same network', async () => {
    const c = await newCamp();
    let last;
    for (let i = 0; i < 40; i++) { last = await call('POST', '/login', { id: c.id, username: 'ref1', password: 'wrong' + i }); if (last.status === 429) break; }
    assert.equal(last.status, 429);
    assert.ok(await c.tok('ref2', 'refpass'));
});

test('two-step sign-in for the superadmin', async () => {
    const sa = await superadmin();
    const { secret } = (await call('POST', '/superadmin/totp', { op: 'start', password: 'regress-pass' }, sa)).json;
    const at = Math.floor(Date.now() / 30000);
    assert.equal((await call('POST', '/superadmin/totp', { op: 'enable', password: 'regress-pass', code: totpCode(secret, at) }, sa)).json.success, true);
    const no = await call('POST', '/superadmin/login', { password: 'regress-pass' });
    assert.equal(no.json.needCode, true);
    assert.equal(no.json.token, undefined);
    const code = totpCode(secret, Math.floor(Date.now() / 30000));
    const ok = await call('POST', '/superadmin/login', { password: 'regress-pass', code });
    assert.equal(ok.json.success, true);
    assert.equal((await call('POST', '/superadmin/login', { password: 'regress-pass', code })).json.success, false, 'a code works once');
    await call('POST', '/superadmin/totp', { op: 'disable', password: 'regress-pass' }, ok.json.token);
    assert.ok(await superadmin());
});

test('boards get only what changed', async () => {
    const c = await newCamp();
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api?action=stream&id=${c.id}`, { signal: ctrl.signal });
    const reader = res.body.getReader(), dec = new TextDecoder();
    let text = '';
    const until = async re => { while (!re.test(text)) { const { value, done } = await reader.read(); if (done) break; text += dec.decode(value); } };
    await until(/\ndata: \{.*\}\n\n/);
    await call('POST', `/api/instant?id=${c.id}`, { teamId: 't_2', delta: 4 }, c.r1);
    await until(/event: patch\ndata: .*\n\n/);
    ctrl.abort();
    const patch = JSON.parse(text.match(/event: patch\ndata: (.*)\n/)[1]);
    assert.deepEqual(patch.teams.map(t => [t.id, t.score]), [['t_2', 4]]);
    assert.deepEqual(patch.order, ['t_1', 't_2']);
});

test('webhooks cannot reach the server\'s own network', async () => {
    let hits = 0;
    const inner = http.createServer((q, s) => { hits++; s.end('{}'); }).listen(0);
    await new Promise(r => inner.once('listening', r));
    delete process.env.NOTIFY_ALLOW_PRIVATE;
    const { sendToChannel } = await import('../lib/notify.js');
    await assert.rejects(async () => sendToChannel({ type: 'webhook', url: `http://127.0.0.1:${inner.address().port}/` }, { text: 'x' }));
    const c = await newCamp({ notify: { channels: [{ type: 'webhook', url: `http://127.0.0.1:${inner.address().port}/` }], events: {} } });
    await call('POST', `/api/finish?id=${c.id}`, { announce: true }, c.op);
    await new Promise(r => setTimeout(r, 400));
    inner.close();
    assert.equal(hits, 0);
});

test('images nothing uses any more are removed; used ones stay', async () => {
    const png = n => 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('x' + n)]).toString('base64');
    const gone = await newCamp({ logo: png(1) }), kept = await newCamp({ logo: png(2) });
    const nameOf = async c => (await c.poll()).logo.split('/').pop();
    const goneName = await nameOf(gone), first = await nameOf(kept);
    await call('POST', `/api?id=${kept.id}`, { logo: png(3) }, kept.op);
    const second = await nameOf(kept);
    await call('POST', `/superadmin/camps/${gone.id}/delete`, {}, gone.sa);
    assert.equal((await call('POST', `/superadmin/camps/${gone.id}/purge`, {}, gone.sa)).status, 200);
    const { store } = await import('../db/index.js');
    await cleanMedia();
    assert.ok(await store.getMedia(goneName), 'young images are never touched');
    const real = Date.now;
    Date.now = () => real() + 40 * 86400000;
    try { await cleanMedia(); } finally { Date.now = real; }
    assert.equal(await store.getMedia(goneName), null);
    assert.ok(await store.getMedia(first), 'the history can still undo to it');
    assert.ok(await store.getMedia(second));
});

test('security headers and compression', async () => {
    const r = await fetch(base + '/operator.html');
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('content-encoding'), 'gzip');
    assert.doesNotMatch((await fetch(base + '/widget.html')).headers.get('content-security-policy') || '', /frame-ancestors 'none'|frame-ancestors 'self'/);
});

test('works in a sub-folder as well as at the root', async () => {
    assert.equal((await fetch(base + '/camp/health')).status, 200);
    assert.equal((await fetch(base + '/camp/operator.html')).status, 200);
    assert.equal((await fetch(base + '/health')).status, 200);
    // The landing page uses relative links, so its address must end in a slash.
    assert.equal((await fetch(base + '/camp', { redirect: 'manual' })).headers.get('location'), '/camp/');
    for (const p of ['/', '/camp/', '/camp?lang=en']) assert.match(await (await fetch(base + p)).text(), /landing\/landing\.js/, p);
});

test('a backup of the former PHP edition can still be imported', async () => {
    const { createHash } = await import('node:crypto');
    const image = Buffer.from('89504e470d0a1a0a7068', 'hex');
    const name = createHash('sha256').update(image).digest('hex').slice(0, 32) + '.png';
    const sa = await superadmin();
    const r = await call('POST', '/superadmin/import', {
        format: 'sim-camp-backup', version: 1, source: 'php', media: { [name]: image.toString('base64') },
        camps: [{
            id: 'from_php', title: 'Old', orgName: 'O', campType: 'simple', logo: 'media.php?f=' + name, password: '$2y$10$' + 'a'.repeat(53), users: [], stages: [],
            teams: [{ id: 't_1', name: 'One', score: 7, stageScores: [], judgeStageScores: [], scoreLogs: [{ id: 'log_1', type: 'instant', value: 7, timestamp: 1000 }] }]
        }]
    }, sa);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual([r.json.media, r.json.foreignPasswords], [1, true]);
    const s = (await call('GET', '/api?action=poll&id=from_php')).json;
    assert.equal(teamOf(s).score, 7);
    assert.equal(s.logo, '/media/' + name);
    assert.equal((await fetch(base + s.logo)).status, 200);
    assert.notEqual((await call('POST', '/login', { id: 'from_php', username: 'admin', password: '$2y$10$' + 'a'.repeat(53) })).json.success, true);
});

test('time stages of a simple camp give points by rank, and follow every change', async () => {
    const teams = ['t_1', 't_2', 't_3'].map((id, i) => ({ id, name: 'T' + i, color: '#ff0000' }));
    const stage = { id: 's_t', name: 'Time', unit: 'time', timeOrder: 'asc', multiplier: 2 };
    const c = await newCamp({ teams, stages: [stage], tieredPointsLadder: [50, 30] });
    const scores = s => ['t_1', 't_2', 't_3'].map(id => teamOf(s, id).score);
    const record = (map, tok = c.r1) => call('POST', `/api/judge_stage_score?id=${c.id}`, { stageId: 's_t', scores: map }, tok);
    const r = await record({ t_1: 80, t_2: 60 });
    assert.deepEqual(['t_1', 't_2'].map(id => r.json.teams.find(t => t.id === id).score), [60, 100], 'the faster team gets more, at once');
    assert.equal(teamOf(await c.poll(c.op), 't_3').stageScores.s_t, undefined, 'no time yet: no points');
    await record({ t_3: 60 });
    assert.deepEqual(scores(await c.poll(c.op)), [60, 100, 100], 'equal times, equal points');
    await record({ t_3: '-' });
    assert.deepEqual(scores(await c.poll(c.op)), [60, 100, 0], 'did not finish');
    await call('POST', `/api/stage_scores?id=${c.id}`, { stageId: 's_t', scores: { t_1: 10 } }, c.op);
    assert.deepEqual(scores(await c.poll(c.op)), [100, 60, 0], 'a corrected time moves the others too');
    assert.equal((await call('POST', `/api/team_logs?id=${c.id}`, { teamId: 't_1', stageValues: { s_t: 5 } }, c.op)).status, 400);
    const set = async b => assert.equal((await call('POST', `/api?id=${c.id}`, b, c.op)).status, 200);
    await set({ tieredPointsLadder: [10, 5] });
    assert.deepEqual(scores(await c.poll(c.op)), [20, 10, 0], 'new ladder');
    await set({ stages: [{ ...stage, unit: 'time', timeOrder: 'desc' }] });
    assert.deepEqual(scores(await c.poll(c.op)), [10, 20, 0], 'endurance: longer is better');
    await set({ timeScoring: 'seconds' });
    assert.deepEqual(scores(await c.poll(c.op)), [10, 60, 0], 'switched off: the seconds');
    await set({ timeScoring: 'rank' });
    assert.deepEqual(scores(await c.poll(c.op)), [10, 20, 0]);
    await set({ stages: [{ ...stage, unit: 'points' }] });
    assert.deepEqual(scores(await c.poll(c.op)), [10, 60, 0], 'no longer a time stage');
});

test('camps from before the option keep their totals until it is switched on', async () => {
    const sa = await superadmin();
    const old = { id: 'old-time-camp', title: 'Old', password: '', campType: 'simple', stages: [{ id: 's_t', name: 'Time', unit: 'time', timeOrder: 'asc' }], users: [],
        teams: [{ id: 't_1', name: 'A', stageScores: { s_t: 40 }, judgeStageScores: { s_t: { r: { score: 40, timestamp: 1 } } } }, { id: 't_2', name: 'B', stageScores: { s_t: 30 } }] };
    const r = await call('POST', '/superadmin/import', { format: 'sim-camp-backup', version: 1, camps: [old] }, sa);
    assert.equal(r.status, 200, r.text);
    const id = r.json.imported[0].id;
    const poll = async () => (await call('GET', `/api?action=poll&id=${id}`)).json.teams.map(t => t.score);
    assert.deepEqual(await poll(), [40, 30]);
    const form = { campId: id, orgName: 'O', title: 'Old', campType: 'simple', teams: old.teams.map(t => ({ id: t.id, name: t.name })), stages: old.stages, users: [] };
    assert.equal((await call('POST', '/setup', { ...form, base: {}, timeScoring: 'rank' }, sa)).json.success, true);
    assert.deepEqual(await poll(), [400, 500], 'the time without a referee entry is ranked too');
});
