// Reads the .env file next to server.js (when there is one). Variables that are already set, e.g. in
// cPanel's "Setup Node.js App", win. Works on every Node.js version the app supports.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export function parseEnv(text) {
    const out = {};
    for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
        if (!m) continue;
        const q = /^(["'])([\s\S]*?)\1/.exec(m[2]);
        out[m[1]] = q ? q[2] : m[2].replace(/\s+#.*$/, '');
    }
    return out;
}

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (process.env.NODE_ENV !== 'test' && fs.existsSync(file)) {
    for (const [k, v] of Object.entries(parseEnv(fs.readFileSync(file, 'utf8')))) if (process.env[k] === undefined && v !== '') process.env[k] = v;
}
