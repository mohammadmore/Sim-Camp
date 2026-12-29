// SQL store for cPanel hosting: MySQL / MariaDB (mysql2, pure JavaScript) or a local SQLite file
// (node:sqlite, built into Node.js 22.5+). Several server processes may share one database.
//
// Every write to a camp locks its row and raises "rev" (the document changed) and/or "seq" (its
// scores changed). Other processes notice both through one small query per second.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadMysql } from './mysql.js';
import { ConflictError, ExistsError, NotFoundError } from './errors.js';

const envInt = (name, def) => { const v = parseInt(process.env[name], 10); return Number.isFinite(v) && v > 0 ? v : def; };
const PREFIX = /^[A-Za-z0-9_]{0,20}$/.test(process.env.DB_PREFIX ?? 'sc_') ? (process.env.DB_PREFIX ?? 'sc_') : 'sc_';
const T = { camps: PREFIX + 'camps', logs: PREFIX + 'logs', settings: PREFIX + 'settings', media: PREFIX + 'media' };
const WATCH_MS = envInt('DB_WATCH_MS', 1000);
const TOMBSTONE_MS = 3600000; // deleted scores stay marked this long so every process sees the removal

// Relative to the app, not to the folder the process was started in (cron, Passenger).
export const sqliteFile = () => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', process.env.SQLITE_FILE || 'data/simcamp.sqlite');

// ---- drivers: query(sql, params) -> rows, tx(fn(query)) ----
async function mysqlDriver() {
    const mysql = await loadMysql();
    const pool = mysql.createPool({
        ...(process.env.DB_SOCKET ? { socketPath: process.env.DB_SOCKET } : { host: process.env.DB_HOST || 'localhost', port: envInt('DB_PORT', 3306) }),
        user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME,
        charset: 'utf8mb4', connectionLimit: envInt('DB_POOL', 5), maxIdle: 2, idleTimeout: 60000, enableKeepAlive: true,
        connectTimeout: 8000
    });
    const ID = 'CHARACTER SET ascii COLLATE ascii_bin';
    return {
        mode: 'mysql', lock: ' FOR UPDATE',
        insertIgnore: 'INSERT IGNORE INTO', upsert: (cols, key) => ' ON DUPLICATE KEY UPDATE ' + cols.filter(c => !key.includes(c)).map(c => `${c} = VALUES(${c})`).join(', '),
        isDuplicate: e => e.code === 'ER_DUP_ENTRY',
        isBusy: e => e.code === 'ER_LOCK_DEADLOCK' || e.code === 'ER_LOCK_WAIT_TIMEOUT',
        schema: [
            `CREATE TABLE IF NOT EXISTS ${T.camps} (id VARCHAR(64) ${ID} NOT NULL PRIMARY KEY, doc LONGTEXT NOT NULL, rev INT NOT NULL, seq INT NOT NULL DEFAULT 0) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
            `CREATE TABLE IF NOT EXISTS ${T.logs} (camp_id VARCHAR(64) ${ID} NOT NULL, id VARCHAR(64) ${ID} NOT NULL, data MEDIUMTEXT NOT NULL, seq INT NOT NULL, deleted_at BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (camp_id, id), KEY camp_seq (camp_id, seq)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
            `CREATE TABLE IF NOT EXISTS ${T.settings} (name VARCHAR(100) ${ID} NOT NULL PRIMARY KEY, value LONGTEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
            `CREATE TABLE IF NOT EXISTS ${T.media} (name VARCHAR(64) ${ID} NOT NULL PRIMARY KEY, content_type VARCHAR(50) NOT NULL, data LONGBLOB NOT NULL, created_at BIGINT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
        ],
        async query(sql, params = []) { return (await pool.query(sql, params))[0]; },
        async tx(fn) {
            const c = await pool.getConnection();
            try {
                await c.beginTransaction();
                const out = await fn(async (sql, params = []) => (await c.query(sql, params))[0]);
                await c.commit();
                return out;
            } catch (e) {
                try { await c.rollback(); } catch (e2) { c.destroy(); }
                throw e;
            } finally { c.release(); }
        }
    };
}

async function sqliteDriver() {
    let DatabaseSync;
    try { ({ DatabaseSync } = await import('node:sqlite')); } catch (e) {
        throw new Error('SQLite needs Node.js 22.5 or newer. Set DB_NAME, DB_USER and DB_PASSWORD to use MySQL instead.');
    }
    const file = sqliteFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(file);
    db.exec('PRAGMA busy_timeout = 8000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    const run = async (sql, params = []) => {
        const st = db.prepare(sql);
        return /^\s*(SELECT|PRAGMA)/i.test(sql) ? st.all(...params) : (st.run(...params), []);
    };
    // One connection: statements outside a transaction must not slip into a running one.
    let tail = Promise.resolve();
    const serial = fn => { const p = tail.then(fn, fn); tail = p.catch(() => {}); return p; };
    return {
        mode: 'sqlite', lock: '',
        insertIgnore: 'INSERT OR IGNORE INTO', upsert: (cols, key) => ` ON CONFLICT(${key.join(', ')}) DO UPDATE SET ` + cols.filter(c => !key.includes(c)).map(c => `${c} = excluded.${c}`).join(', '),
        isDuplicate: e => /UNIQUE constraint/i.test(e.message),
        isBusy: e => /database is locked|SQLITE_BUSY/i.test(e.message),
        schema: [
            `CREATE TABLE IF NOT EXISTS ${T.camps} (id TEXT PRIMARY KEY, doc TEXT NOT NULL, rev INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0)`,
            `CREATE TABLE IF NOT EXISTS ${T.logs} (camp_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL, deleted_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (camp_id, id))`,
            `CREATE INDEX IF NOT EXISTS ${PREFIX}camp_seq ON ${T.logs} (camp_id, seq)`,
            `CREATE TABLE IF NOT EXISTS ${T.settings} (name TEXT PRIMARY KEY, value TEXT NOT NULL)`,
            `CREATE TABLE IF NOT EXISTS ${T.media} (name TEXT PRIMARY KEY, content_type TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL)`
        ],
        query: (sql, params) => serial(() => run(sql, params)),
        tx: fn => serial(async () => {
            db.exec('BEGIN IMMEDIATE');
            try { const out = await fn(run); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) { /* already closed */ } throw e; }
        })
    };
}

export function createSqlStore(kind) {
    let ready = null;
    // Connects and creates the tables on first use; a failure is retried by the next call.
    const driver = () => (ready ||= (async () => {
        const d = await (kind === 'sqlite' ? sqliteDriver() : mysqlDriver());
        for (const s of d.schema) await d.query(s);
        return d;
    })().catch(e => { ready = null; throw e; }));

    async function tx(fn) {
        const d = await driver();
        for (let i = 0; ; i++) {
            try { return await d.tx(q => fn(q, d)); } catch (e) {
                if (!d.isBusy(e) || i >= 4) throw e;
                await new Promise(r => setTimeout(r, 20 + Math.random() * 60 * (i + 1)));
            }
        }
    }
    const query = async (sql, params) => (await driver()).query(sql, params);

    // MySQL limits the size of one statement: many rows are written in batches.
    async function writeLogs(q, d, id, seq, logSet, logDelete) {
        const cols = ['camp_id', 'id', 'data', 'seq', 'deleted_at'];
        for (let i = 0; i < logSet.length; i += 100) {
            const part = logSet.slice(i, i + 100);
            await q(`INSERT INTO ${T.logs} (${cols.join(', ')}) VALUES ${part.map(() => '(?, ?, ?, ?, 0)').join(', ')}` + d.upsert(cols, ['camp_id', 'id']),
                part.flatMap(l => [id, l.id, JSON.stringify(l), seq]));
        }
        for (let i = 0; i < logDelete.length; i += 200) {
            const part = logDelete.slice(i, i + 200);
            await q(`UPDATE ${T.logs} SET seq = ?, deleted_at = ? WHERE camp_id = ? AND id IN (${part.map(() => '?').join(', ')})`, [seq, Date.now(), id, ...part]);
        }
        if (logDelete.length) await q(`DELETE FROM ${T.logs} WHERE camp_id = ? AND deleted_at > 0 AND deleted_at < ?`, [id, Date.now() - TOMBSTONE_MS]);
    }

    // ---- change detection (other server processes) ----
    const watchers = new Map(); // campId -> Set<{ rev, seq, onDoc, onLogs }>
    let timer = null, polling = false, lastErrorAt = 0;
    const baseline = (id, key, value) => { for (const w of watchers.get(id) || []) if (w[key] === null) w[key] = value; };
    async function poll() {
        if (polling || !watchers.size) return;
        polling = true;
        try {
            const ids = [...watchers.keys()];
            const rows = new Map((await query(`SELECT id, rev, seq FROM ${T.camps} WHERE id IN (${ids.map(() => '?').join(', ')})`, ids)).map(r => [r.id, r]));
            for (const id of ids) {
                const row = rows.get(id);
                for (const w of [...(watchers.get(id) || [])]) {
                    if (w.rev === null || w.seq === null) continue; // still loading
                    if (!row) { w.onDoc(null, 0); continue; }
                    if (row.seq > w.seq) {
                        const logs = await query(`SELECT id, data, seq, deleted_at FROM ${T.logs} WHERE camp_id = ? AND seq > ? ORDER BY seq`, [id, w.seq]);
                        w.seq = Math.max(w.seq, row.seq, ...logs.map(l => l.seq));
                        if (logs.length) w.onLogs(logs.map(l => ({ type: Number(l.deleted_at) ? 'removed' : 'modified', log: JSON.parse(l.data) })));
                    }
                    if (row.rev > w.rev) {
                        const d = await store.getCampDoc(id);
                        if (d) { w.rev = d.rev; w.onDoc(d.doc, d.rev); }
                    }
                }
            }
        } catch (e) {
            // The next round catches up; do not flood the log while the database is away.
            if (Date.now() - lastErrorAt > 60000) { lastErrorAt = Date.now(); console.error('[watch]', e.message); }
        } finally { polling = false; }
    }

    const store = {
        info() { return { mode: kind, media: kind }; },

        async getCampDoc(id) {
            const [r] = await query(`SELECT doc, rev FROM ${T.camps} WHERE id = ?`, [id]);
            baseline(id, 'rev', r ? r.rev : 0);
            return r ? { doc: JSON.parse(r.doc), rev: r.rev } : null;
        },
        async getCampLogs(id) {
            // seq first: a score written in between is delivered again by the watcher, never missed.
            const [c] = await query(`SELECT seq FROM ${T.camps} WHERE id = ?`, [id]);
            const rows = await query(`SELECT data FROM ${T.logs} WHERE camp_id = ? AND deleted_at = 0`, [id]);
            baseline(id, 'seq', c ? c.seq : 0);
            return rows.map(r => JSON.parse(r.data));
        },
        async createCamp(id, doc, logs = []) {
            return tx(async (q, d) => {
                try { await q(`INSERT INTO ${T.camps} (id, doc, rev, seq) VALUES (?, ?, 1, 1)`, [id, JSON.stringify(doc)]); } catch (e) {
                    if (d.isDuplicate(e)) throw new ExistsError();
                    throw e;
                }
                await q(`DELETE FROM ${T.logs} WHERE camp_id = ?`, [id]);
                await writeLogs(q, d, id, 1, logs, []);
                return 1;
            });
        },
        async commit(id, { expectedRev, docChanges = {}, logSet = [], logDelete = [] }) {
            const hasDoc = Object.keys(docChanges).length > 0, hasLogs = logSet.length + logDelete.length > 0;
            const res = await tx(async (q, d) => {
                const [c] = await q(`SELECT ${hasDoc ? 'doc, ' : ''}rev, seq FROM ${T.camps} WHERE id = ?${d.lock}`, [id]);
                if (!c) throw new NotFoundError();
                if (hasDoc && expectedRev !== undefined && c.rev !== expectedRev) throw new ConflictError();
                const rev = c.rev + (hasDoc ? 1 : 0), seq = c.seq + (hasLogs ? 1 : 0);
                if (hasDoc) {
                    const doc = JSON.parse(c.doc);
                    for (const [k, v] of Object.entries(docChanges)) if (v !== undefined) doc[k] = v;
                    await q(`UPDATE ${T.camps} SET doc = ?, rev = ?, seq = ? WHERE id = ?`, [JSON.stringify(doc), rev, seq, id]);
                } else await q(`UPDATE ${T.camps} SET seq = ? WHERE id = ?`, [seq, id]);
                if (hasLogs) await writeLogs(q, d, id, seq, logSet, logDelete);
                return { rev, seq, before: c };
            });
            // Our own change needs no echo, unless another process changed something just before it.
            for (const w of watchers.get(id) || []) {
                if (w.rev === res.before.rev) w.rev = res.rev;
                if (w.seq === res.before.seq) w.seq = res.seq;
            }
            return res.rev;
        },
        async deleteCamp(id) {
            await tx(async q => { await q(`DELETE FROM ${T.logs} WHERE camp_id = ?`, [id]); await q(`DELETE FROM ${T.camps} WHERE id = ?`, [id]); });
        },
        async listCamps(fields) {
            return (await query(`SELECT id, doc FROM ${T.camps}`)).map(r => {
                const doc = JSON.parse(r.doc), out = { id: r.id };
                for (const f of fields) if (doc[f] !== undefined) out[f] = doc[f];
                return out;
            });
        },
        watchCamp(id, { onDoc, onLogs }) {
            const w = { rev: null, seq: null, onDoc, onLogs };
            if (!watchers.has(id)) watchers.set(id, new Set());
            watchers.get(id).add(w);
            if (!timer) { timer = setInterval(poll, WATCH_MS); timer.unref(); }
            return () => {
                const set = watchers.get(id);
                if (set) { set.delete(w); if (!set.size) watchers.delete(id); }
                if (!watchers.size && timer) { clearInterval(timer); timer = null; }
            };
        },

        async getSetting(key) {
            const [r] = await query(`SELECT value FROM ${T.settings} WHERE name = ?`, [key]);
            return r ? JSON.parse(r.value) : null;
        },
        async setSetting(key, value) {
            const d = await driver();
            await d.query(`INSERT INTO ${T.settings} (name, value) VALUES (?, ?)` + d.upsert(['name', 'value'], ['name']), [key, JSON.stringify(value ?? null)]);
        },
        async createSettingIfAbsent(key, value) {
            const d = await driver();
            await d.query(`${d.insertIgnore} ${T.settings} (name, value) VALUES (?, ?)`, [key, JSON.stringify(value)]);
            return store.getSetting(key);
        },

        async putMedia(name, data, contentType) {
            const d = await driver();
            // An image uploaded again counts as new, so the clean-up never removes one that is about to be used.
            await d.query(`INSERT INTO ${T.media} (name, content_type, data, created_at) VALUES (?, ?, ?, ?)` + d.upsert(['name', 'created_at'], ['name']), [name, contentType, Buffer.from(data), Date.now()]);
        },
        async getMedia(name) {
            const [r] = await query(`SELECT data, content_type FROM ${T.media} WHERE name = ?`, [name]);
            return r ? { data: Buffer.from(r.data), contentType: r.content_type } : null;
        },
        async listMedia() { return (await query(`SELECT name, created_at FROM ${T.media}`)).map(r => ({ name: r.name, createdAt: Number(r.created_at) })); },
        // Only while still old: an image uploaded again in the meantime stays.
        async deleteMedia(name, olderThan) { await query(`DELETE FROM ${T.media} WHERE name = ? AND created_at < ?`, [name, olderThan]); }
    };
    return store;
}
