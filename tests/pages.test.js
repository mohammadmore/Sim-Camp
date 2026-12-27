// The pages and their script files fit together (no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = f => fs.readFileSync(path.join(PUBLIC, f), 'utf8');
const pages = fs.readdirSync(PUBLIC).filter(f => f.endsWith('.html'));
const assets = html => [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"$]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|data:)/.test(u));

test('every script and stylesheet a page loads exists', () => {
    for (const p of pages) for (const u of assets(read(p))) assert.ok(fs.existsSync(path.join(PUBLIC, u.split('?')[0])), `${p}: ${u}`);
});

const FOLDERS = { 'operator.html': 'operator', 'superadmin.html': 'superadmin-page', 'board.html': 'board' };
test('the big pages load every file of their folder, boot.js last, and all of them work offline', () => {
    const sw = read('sw.js');
    for (const [page, dir] of Object.entries(FOLDERS)) {
        const used = assets(read(page));
        for (const f of fs.readdirSync(path.join(PUBLIC, dir))) {
            assert.ok(used.includes(`${dir}/${f}`), `${page} does not load ${dir}/${f}`);
            assert.ok(sw.includes(`'${dir}/${f}'`), `sw.js SHELL lacks ${dir}/${f}`);
        }
        assert.equal(used.at(-1), dir + '/boot.js');
    }
});

test('page scripts parse, and no name is declared twice on one page', () => {
    for (const p of pages) {
        const html = read(p), seen = new Map();
        const parts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].map(([, attrs, body]) => {
            const src = /\ssrc="([^"]+)"/.exec(attrs);
            if (!src) return [p, body];
            const f = src[1].split('?')[0];
            return f.startsWith('vendor/') ? null : [f, read(f)];
        }).filter(Boolean);
        for (const [file, code] of parts) {
            new vm.Script(code, { filename: file }); // throws on a syntax error
            // Top level = the smallest indent used by declarations in this script.
            const decl = [...code.matchAll(/^( *)(?:async )?(?:function|const|let|class) +([A-Za-z_$][\w$]*)/gm)];
            const top = Math.min(...decl.map(m => m[1].length));
            for (const [, , name] of decl.filter(m => m[1].length === top)) {
                if (/^\s*\(function|^\s*\(\(\)/m.test(code) && file !== p && !Object.values(FOLDERS).some(d => file.startsWith(d + '/'))) break; // wrapped in its own scope
                assert.ok(!seen.has(name), `${p}: "${name}" is declared in ${seen.get(name)} and again in ${file}`);
                seen.set(name, file);
            }
        }
    }
});
