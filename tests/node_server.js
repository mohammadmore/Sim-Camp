// Runs the shared API scenarios on server.js with the storage adapter given (memory, sqlite or mysql).
import { before, after } from 'node:test';
import { registerScenarios } from './scenarios.js';
import { registerFeatureScenarios } from './scenarios2.js';

const SA_PASS = 'test-superadmin-pass';

export async function runOn(adapter, env = {}) {
    Object.assign(process.env, { NODE_ENV: 'test', DB_ADAPTER: adapter, SUPERADMIN_PASS: SA_PASS, NOTIFY_ALLOW_PRIVATE: '1' }, env);
    const { app, initSecurity } = await import('../server.js');
    let server, base;
    before(async () => {
        await initSecurity();
        server = app.listen(0);
        await new Promise(r => server.once('listening', r));
        base = `http://127.0.0.1:${server.address().port}`;
    });
    after(() => { server.closeAllConnections(); server.close(); setTimeout(() => process.exit(), 300).unref(); });

    async function call(method, path, body, token) {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['X-Auth-Token'] = token;
        const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not json */ }
        return { status: res.status, json, text };
    }
    registerScenarios({ node: true, call, raw: (url, init) => fetch(base + url, init), saPassword: SA_PASS, mediaRe: /^\/media\/[a-f0-9]{32}\.png$/ });
    registerFeatureScenarios({ node: true, call, saPassword: SA_PASS });
}

// MySQL/MariaDB for the tests: TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD, TEST_DB_HOST, TEST_DB_PORT (or TEST_DB_SOCKET).
export function mysqlEnv(prefix) {
    const e = process.env;
    if (!e.TEST_DB_NAME) return null;
    return {
        DB_NAME: e.TEST_DB_NAME, DB_USER: e.TEST_DB_USER || '', DB_PASSWORD: e.TEST_DB_PASSWORD || '',
        DB_HOST: e.TEST_DB_HOST || '127.0.0.1', DB_PORT: e.TEST_DB_PORT || '3306', DB_SOCKET: e.TEST_DB_SOCKET || '', DB_PREFIX: prefix
    };
}

// Removes the tables a test run created.
export async function dropTables(env) {
    const mysql = (await import('mysql2/promise')).default;
    const c = await mysql.createConnection({ host: env.DB_HOST, port: Number(env.DB_PORT), socketPath: env.DB_SOCKET || undefined, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME });
    for (const t of ['camps', 'logs', 'settings', 'media']) await c.query('DROP TABLE IF EXISTS `' + env.DB_PREFIX + t + '`');
    await c.end();
}
