// Packs the Node.js app for cPanel ("Setup Node.js App") into dist/sim-camp-node.zip:
//   npm run build:cpanel
// The archive holds only what the server needs. It never holds .env, data/, backups/ or node_modules
// (dependencies are installed on the host), so extracting it over an existing install keeps the data.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const INCLUDE = ['app.cjs', 'server.js', 'package.json', 'package-lock.json', '.env.example', 'README.md', 'DEPLOY.md', 'lib', 'db', 'routes', 'public', 'scripts/backup.mjs'];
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
const out = path.join(ROOT, 'dist', 'sim-camp-node.zip');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zip(files));
console.log(`${path.relative(ROOT, out)}: ${files.length} files, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
