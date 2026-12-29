// Packs the Node.js app for cPanel ("Setup Node.js App") into dist/sim-camp-node.zip:
//   npm run build:cpanel
// The archive holds only what the server needs. It never holds .env, data/, backups/ or node_modules
// so extracting it over an existing install keeps the data. The dependencies (pure JavaScript) are bundled into
// vendor/deps.cjs, so "Run NPM Install" is not needed on the host.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const INCLUDE = ['app.cjs', 'server.js', '.env.example', 'README.md', 'DEPLOY.md', 'lib', 'db', 'routes', 'setup', 'public', 'scripts/backup.mjs'];
const SKIP = /(^|\/)(\.DS_Store|.*\.zip|.*\.log|.*\.sqlite.*|\.env)$/;

function list(rel) {
    const abs = path.join(ROOT, rel);
    if (!fs.statSync(abs).isDirectory()) return SKIP.test(rel) ? [] : [rel];
    return fs.readdirSync(abs).sort().flatMap(n => list(`${rel}/${n}`));
}

// Minimal ZIP writer (deflate), so the build needs no extra package or system tool.
function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const { name, data } of files) {
        const n = Buffer.from(name, 'utf8'), body = zlib.deflateRawSync(data, { level: 9 });
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(8, 4);
        common.writeUInt16LE(time, 6); common.writeUInt16LE(date, 8);
        common.writeUInt32LE(zlib.crc32 ? zlib.crc32(data) : crc32(data), 10);
        common.writeUInt32LE(body.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(n.length, 22);
        parts.push(Buffer.from('504b0304', 'hex'), common, n, body);
        const tail = Buffer.alloc(14);
        tail.writeUInt32LE((0o100644 << 16) >>> 0, 6); tail.writeUInt32LE(offset, 10);
        central.push(Buffer.from('504b01021403', 'hex'), common, tail, n);
        offset += 30 + n.length + body.length;
    }
    const dir = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, dir, end]);
}
function crc32(buf) {
    let c, crc = 0xffffffff;
    for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
    return (crc ^ 0xffffffff) >>> 0;
}

const files = INCLUDE.flatMap(list).map(name => ({ name, data: fs.readFileSync(path.join(ROOT, name)) }));

// ---- dependencies in one file ----
const bundle = esbuild.buildSync({
    stdin: { contents: "module.exports = { express: require('express'), compression: require('compression'), mysql: require('mysql2/promise') };", resolveDir: ROOT },
    bundle: true, platform: 'node', target: 'node20', format: 'cjs', write: false, metafile: true, legalComments: 'none'
});
files.push({ name: 'vendor/deps.cjs', data: Buffer.from(bundle.outputFiles[0].contents) });
const used = [...new Set(Object.keys(bundle.metafile.inputs).map(f => (/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f) || [])[1]).filter(Boolean))].sort();
files.push({ name: 'vendor/LICENSES.txt', data: Buffer.from(used.map(dir => {
    const abs = path.join(ROOT, dir), pkg = JSON.parse(fs.readFileSync(path.join(abs, 'package.json'), 'utf8'));
    const file = fs.readdirSync(abs).find(f => /^licen[cs]e/i.test(f));
    return `${pkg.name} ${pkg.version} (${pkg.license})\n\n${file ? fs.readFileSync(path.join(abs, file), 'utf8').trim() : ''}`;
}).join('\n\n' + '-'.repeat(80) + '\n\n') + '\n') });
function replaceIn(name, pairs) {
    const f = files.find(x => x.name === name);
    let text = f.data.toString('utf8');
    for (const [from, to] of pairs) {
        if (text.split(from).length !== 2) throw new Error(`${name}: "${from}" must be there exactly once`);
        text = text.replace(from, () => to);
    }
    f.data = Buffer.from(text);
}
replaceIn('server.js', [["import express from 'express';", "import deps from './vendor/deps.cjs';"], ["import compression from 'compression';", 'const { express, compression } = deps;']]);
replaceIn('db/mysql.js', [["(await import('mysql2/promise')).default", "(await import('../vendor/deps.cjs')).default.mysql"]]);
for (const f of files) if (/^(server|lib|db|routes|setup|scripts)\b.*\.m?js$/.test(f.name) && /(from|import\()\s*'(?![./]|node:)(?!(fs|path|crypto|zlib|util|url|http|https|net|dns|os|events|stream|child_process|dns\/promises)')/.test(f.data)) throw new Error(`${f.name} imports a package that is not in the bundle`);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
files.push({ name: 'INSTALL.html', data: fs.readFileSync(path.join(ROOT, 'docs/install-guide.html')) });
files.push({ name: 'package.json', data: Buffer.from(JSON.stringify({ name: pkg.name, version: pkg.version, description: pkg.description, main: pkg.main, type: pkg.type, private: true, engines: pkg.engines }, null, 2) + '\n') });

const out = path.join(ROOT, 'dist', 'sim-camp-node.zip');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zip(files));
console.log(`${path.relative(ROOT, out)}: ${files.length} files, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
