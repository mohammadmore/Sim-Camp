// First setup in the browser: asks for the superadmin password and the database, tests them, writes .env
// and ends the process, so the host starts the app itself on the next request.
//
// Anyone may reach the address before it is set up, so the page asks for the code in setup-code.txt,
// which only someone with access to the files of the host can read.
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { parseEnv } from '../lib/env.js';
import { loadMysql } from '../db/mysql.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const ENV_FILE = path.join(ROOT, '.env'), CODE_FILE = path.join(ROOT, 'setup-code.txt');
const SOCKETS = ['/var/lib/mysql/mysql.sock', '/run/mysqld/mysqld.sock', '/var/run/mysqld/mysqld.sock', '/tmp/mysql.sock'];
const FONTS = path.join(ROOT, 'public/vendor/vazirmatn/fonts/webfonts');
const FILES = {
    'Vazirmatn-Regular.woff2': [FONTS, 'font/woff2'], 'Vazirmatn-Bold.woff2': [FONTS, 'font/woff2'],
    'logo.webp': [path.join(ROOT, 'public/landing/img'), 'image/webp']
};
const MAX_WRONG = 10;
const hasSqlite = await import('node:sqlite').then(() => true, () => false);

const newCode = () => String(crypto.randomInt(10000000, 100000000));
try { fs.writeFileSync(CODE_FILE, newCode() + '\n', { flag: 'wx', mode: 0o600 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
let wrong = 0;
// Read every time: several processes of the app may be running.
function codeMatches(given) {
    let code = '';
    try { code = fs.readFileSync(CODE_FILE, 'utf8').trim(); } catch (e) { /* removed: no code is valid */ }
    const digits = String(given || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
    if (code && digits === code) return true;
    if (++wrong >= MAX_WRONG) { wrong = 0; fs.writeFileSync(CODE_FILE, newCode() + '\n', { mode: 0o600 }); }
    return false;
}

class Problem extends Error { constructor(field, message) { super(message); this.field = field; } }

/** One line of .env that lib/env.js reads back unchanged. */
export function envLine(name, value) {
    for (const line of [`${name}=${value}`, `${name}="${value}"`, `${name}='${value}'`]) if (!/[\r\n]/.test(value) && parseEnv(line)[name] === value) return line;
    return null;
}

const DB_ERRORS = {
    ER_ACCESS_DENIED_ERROR: ['user', 'نام کاربری یا رمز دیتابیس درست نیست. نام کاربر را کامل و با پیشوند هاست بنویسید، مثل asva_simcamp. اگر رمز یادتان نیست، در MySQL Databases روی Change Password بزنید.'],
    ER_DBACCESS_DENIED_ERROR: ['name', 'این کاربر به این دیتابیس وصل نشده، یا نام دیتابیس درست نیست. در MySQL Databases بخش Add User To Database را انجام دهید و ALL PRIVILEGES را تیک بزنید.'],
    ER_BAD_DB_ERROR: ['name', 'دیتابیسی با این نام وجود ندارد. نام را کامل و با پیشوند هاست بنویسید، مثل asva_simcamp.'],
    ER_TABLEACCESS_DENIED_ERROR: ['name', 'این کاربر اجازه ساختن جدول ندارد. در MySQL Databases برای همین کاربر ALL PRIVILEGES را تیک بزنید.']
};

/** Connects as the app will; returns the settings that worked. */
async function tryMysql({ name, user, password, host }) {
    const mysql = await loadMysql();
    const [, h, port] = /^(.*?)(?::(\d+))?$/.exec(host || 'localhost');
    const ways = [{ host: h, port: +port || 3306 }];
    // Some hosts accept the user only through the local socket.
    if (h === 'localhost') for (const s of SOCKETS) if (fs.existsSync(s)) ways.push({ socketPath: s });
    let first = null;
    for (const way of ways) {
        let c = null;
        try {
            c = await mysql.createConnection({ ...way, user, password, database: name, charset: 'utf8mb4', connectTimeout: 6000 });
            await c.query('CREATE TABLE IF NOT EXISTS sc_setup_test (id INT PRIMARY KEY) ENGINE=InnoDB');
            await c.query('DROP TABLE sc_setup_test');
            const kept = await c.query("SELECT 1 FROM sc_settings WHERE name = 'superadmin_password_custom'").then(([r]) => r.length > 0, () => false);
            return { way, kept };
        } catch (e) {
            // What the database itself says explains more than a refused connection.
            if (!first || (DB_ERRORS[e.code] && !DB_ERRORS[first.code])) first = e;
        } finally { if (c) await c.end().catch(() => {}); }
    }
    const [field, text] = DB_ERRORS[first.code] || ['host', `ارتباط با سرور دیتابیس برقرار نشد (${first.code || first.message}). آدرس سرور معمولاً localhost است؛ اگر هاست آدرس دیگری داده، همان را بنویسید.`];
    throw new Problem(field, text);
}

async function save(body) {
    const s = k => (typeof body[k] === 'string' ? body[k] : '');
    if (!codeMatches(s('code'))) throw new Problem('code', 'کد نصب درست نیست. فایل setup-code.txt را در File Manager دوباره باز کنید و عدد داخلش را این‌جا بنویسید.');
    const pass = s('pass');
    if (pass.length < 8) throw new Problem('pass', 'رمز مدیر باید حداقل ۸ کاراکتر باشد.');
    const base = s('base').replace(/\/+$/, '');
    if (!/^(\/[\w.~-]+)*$/.test(base)) throw new Problem('', 'آدرس این صفحه قابل تشخیص نیست. دقیقاً همان آدرسی را باز کنید که در Application URL نوشته‌اید.');
    const values = { SUPERADMIN_PASS: pass };
    if (base) values.BASE_PATH = base;
    let kept = false;
    if (s('db') === 'sqlite') {
        if (!hasSqlite) throw new Problem('', 'برای نصب بدون دیتابیس، نسخه Node.js باید ۲۲٫۱۳ یا بالاتر باشد.');
        values.DB_ADAPTER = 'sqlite';
    } else {
        const db = { name: s('name').trim(), user: s('user').trim(), password: s('dbpass'), host: s('host').trim() };
        if (!db.name) throw new Problem('name', 'نام دیتابیس را بنویسید.');
        if (!db.user) throw new Problem('user', 'نام کاربر دیتابیس را بنویسید.');
        const found = await tryMysql(db);
        kept = found.kept;
        Object.assign(values, { DB_NAME: db.name, DB_USER: db.user, DB_PASSWORD: db.password });
        if (found.way.socketPath) values.DB_SOCKET = found.way.socketPath;
        else Object.assign(values, { DB_HOST: found.way.host, DB_PORT: String(found.way.port) });
    }
    const lines = Object.entries(values).filter(([, v]) => v !== '').map(([k, v]) => {
        const line = envLine(k, v);
        if (line === null) throw new Problem(k === 'DB_PASSWORD' ? 'dbpass' : 'pass', 'این رمز ترکیبی از علامت‌ها دارد که قابل ذخیره نیست. یکی از علامت‌های \' یا " را از آن بردارید.');
        return line;
    });
    try {
        fs.writeFileSync(ENV_FILE, `# Written by the setup page. All settings: .env.example\n${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
    } catch (e) {
        if (e.code === 'EEXIST') throw new Problem('', 'نصب قبلاً انجام شده است. صفحه را یک بار تازه کنید.');
        throw new Problem('', `فایل تنظیمات ساخته نشد (${e.code}). در File Manager بررسی کنید که پوشه برنامه قابل نوشتن باشد (Permissions برابر 755).`);
    }
    return { ok: true, kept };
}

// The other processes leave when the settings appear; the host then starts the app.
function finish() {
    try {
        fs.rmSync(CODE_FILE, { force: true });
        fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
        fs.writeFileSync(path.join(ROOT, 'tmp', 'restart.txt'), new Date().toISOString());
    } catch (e) { console.error('Setup:', e.message); }
    setTimeout(() => process.exit(0), 400);
}

const page = fs.readFileSync(path.join(HERE, 'page.html'), 'utf8').replace('data-sqlite=""', `data-sqlite="${hasSqlite ? 1 : 0}"`);

const server = http.createServer(async (req, res) => {
    const send = (status, type, data) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' }); res.end(data); };
    const json = (status, data) => send(status, 'application/json; charset=utf-8', JSON.stringify(data));
    const url = new URL(req.url, 'http://x');
    if (fs.existsSync(ENV_FILE)) {
        json(503, { status: 'starting' });
        return finish();
    }
    const file = path.posix.basename(url.pathname);
    if (req.method === 'POST' && url.searchParams.has('setup')) {
        // Only this page sends JSON; a form on another site cannot.
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'JSON only' });
        let text = '';
        for await (const chunk of req) { text += chunk; if (text.length > 10000) return json(413, { error: 'too large' }); }
        try {
            const out = await save(JSON.parse(text));
            json(200, out);
            finish();
        } catch (e) {
            if (!(e instanceof Problem)) console.error('Setup:', e);
            json(400, { field: e.field || '', error: e instanceof Problem ? e.message : 'خطای پیش‌بینی‌نشده. فایل stderr.log را در پوشه برنامه ببینید.' });
        }
    } else if (file === 'health') json(503, { status: 'setup' });
    else if (Object.hasOwn(FILES, file)) send(200, FILES[file][1], fs.readFileSync(path.join(FILES[file][0], file)));
    else if (req.method === 'GET' && !/\.(?!html$)\w+$/.test(file)) send(200, 'text/html; charset=utf-8', page);
    else send(404, 'text/plain', 'Not found');
});
server.listen(process.env.PORT || 3000, () => console.log('Setup page is open; the code is in setup-code.txt'));
