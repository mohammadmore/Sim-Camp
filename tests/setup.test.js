// The setup page of a fresh install, and the nightly backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseEnv } from '../lib/env.js';
import { backupDue, autoBackup } from '../lib/backup.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasSqlite = await import('node:sqlite').then(() => true, () => false);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// A copy of the app without .env; the host is imitated by starting it again when it ends.
function install(port) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simcamp-setup-'));
    for (const f of ['app.cjs', 'server.js', 'package.json', 'lib', 'db', 'routes', 'setup', 'public']) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port) };
    let child, stopped = false, starts = 0;
    const start = () => { if (!stopped) { starts++; child = spawn(process.execPath, [path.join(dir, 'app.cjs')], { env, cwd: '/', stdio: 'ignore' }); child.on('exit', start); } };
    start();
    return { dir, starts: () => starts, stop() { stopped = true; child.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const until = async fn => { for (let i = 0; i < 100; i++) { const v = await fn().catch(() => null); if (v) return v; await sleep(100); } throw new Error('timeout'); };

test('a fresh install is set up in the browser', { skip: !hasSqlite && 'needs node:sqlite' }, async () => {
    const port = 4871, base = `http://127.0.0.1:${port}/camp`, app = install(port);
    try {
        await until(() => fetch(base + '/health').then(async r => (await r.json()).status === 'setup'));
        for (const p of ['', '/', '/superadmin.html']) assert.match(await (await fetch(base + p)).text(), /setup-code\.txt/);
        assert.equal((await fetch(base + '/setup-code.txt')).status, 404);
        const codeFile = path.join(app.dir, 'setup-code.txt'), code = () => fs.readFileSync(codeFile, 'utf8').trim();
        assert.equal(fs.statSync(codeFile).mode & 0o777, 0o600);
        const send = async body => { const r = await fetch(base + '/?setup=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pass: 'a "good" # pass', db: 'sqlite', base: '/camp', ...body }) }); return { status: r.status, ...(await r.json()) }; };

        const first = code();
        for (let i = 0; i < 10; i++) assert.equal((await send({ code: '1' })).field, 'code');
        assert.notEqual(code(), first, 'guessing changes the code');
        assert.equal((await send({ code: first })).field, 'code');
        assert.equal((await send({ code: code(), pass: 'short' })).field, 'pass');
        assert.equal((await send({ code: code(), db: 'mysql', name: 'x', user: 'x', host: '127.0.0.1:1' })).field, 'host');
        assert.equal(fs.existsSync(path.join(app.dir, '.env')), false);

        assert.equal((await send({ code: code().replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]) })).ok, true);
        await until(() => fetch(base + '/health').then(async r => (await r.json()).status === 'ok'));
        assert.equal(app.starts(), 2);
        assert.equal(fs.existsSync(codeFile), false);
        assert.deepEqual(parseEnv(fs.readFileSync(path.join(app.dir, '.env'), 'utf8')), { SUPERADMIN_PASS: 'a "good" # pass', BASE_PATH: '/camp', DB_ADAPTER: 'sqlite' });
        const login = await (await fetch(base + '/superadmin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'a "good" # pass' }) })).json();
        assert.ok(login.token);
        assert.equal((await fetch(base + '/?setup=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404, 'the setup page is gone');
    } finally { app.stop(); }
});

test('nightly backup: once per night, one process, only the newest files', async () => {
    const h = 3600000, night = Date.UTC(2026, 0, 1, 0), day = Date.UTC(2026, 0, 1, 9);
    assert.equal(backupDue(night - 20 * h, night), true);
    assert.equal(backupDue(night - 2 * h, night), false);
    assert.equal(backupDue(day - 20 * h, day), false);
    assert.equal(backupDue(day - 50 * h, day), true);
    const { createMemoryStore } = await import('../db/memoryStore.js');
    const store = createMemoryStore(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simcamp-backup-'));
    try {
        assert.equal(await autoBackup(store, dir, 2), null, 'nothing to save yet');
        await store.createCamp('c1', { id: 'c1', title: 'x', teams: [] }, []);
        for (const n of ['2020-01-01', '2020-01-02']) { const f = path.join(dir, `sim-camp-backup-${n}.json`); fs.writeFileSync(f, '{}'); fs.utimesSync(f, 1e9, 1e9); }
        const done = (await Promise.all([autoBackup(store, dir, 2), autoBackup(store, dir, 2)])).filter(Boolean);
        assert.equal(done.length, 1);
        assert.equal(JSON.parse(fs.readFileSync(done[0], 'utf8')).camps[0].id, 'c1');
        assert.deepEqual(fs.readdirSync(dir).length, 2);
        assert.equal(await autoBackup(store, dir, 2), null);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
