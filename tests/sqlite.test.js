// The shared API scenarios on a real SQLite file.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { test, after } from 'node:test';
import { runOn } from './node_server.js';

let ok = true;
try { await import('node:sqlite'); } catch (e) { ok = false; }
if (!ok) test('sqlite scenarios', { skip: 'node:sqlite needs Node 22.5+' }, () => {});
else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simcamp-sqlite-'));
    after(() => fs.rmSync(dir, { recursive: true, force: true }));
    await runOn('sqlite', { SQLITE_FILE: path.join(dir, 'db.sqlite') });
}
