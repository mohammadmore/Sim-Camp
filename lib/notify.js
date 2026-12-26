// Messages to a camp's channels (Telegram, Bale, Eitaa bots or any webhook, e.g. an SMS gateway).
// Fire-and-forget: a slow or failing channel never delays or breaks the request that triggered it.
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';

const API = {
    telegram: process.env.NOTIFY_TELEGRAM_API || 'https://api.telegram.org',
    bale: process.env.NOTIFY_BALE_API || 'https://tapi.bale.ai',
    eitaa: process.env.NOTIFY_EITAA_API || 'https://eitaayar.ir/api'
};
const TIMEOUT_MS = 5000;

// A webhook address comes from an organizer: it must not reach the server itself or its internal network.
const privateNets = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) privateNets.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) privateNets.addSubnet(a, p, 'ipv6');
export function isPrivateAddress(ip) {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (v4) ip = v4[1];
    const fam = net.isIP(ip);
    if (!fam) return true;
    if (fam === 6 && /^::ffff:/i.test(ip)) return true;
    return privateNets.check(ip, fam === 6 ? 'ipv6' : 'ipv4');
}
// The check runs on the address that is actually connected to (no DNS tricks in between).
function guardedLookup(host, opts, cb) {
    dns.lookup(host, { ...opts, all: true }, (err, list) => {
        if (err) return cb(err);
        const ok = list.filter(a => !isPrivateAddress(a.address));
        if (!ok.length) return cb(new Error('internal address refused'));
        if (opts.all) cb(null, ok); else cb(null, ok[0].address, ok[0].family);
    });
}
function postWebhook(url, body) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const open = process.env.NOTIFY_ALLOW_PRIVATE === '1';
        const host = u.hostname.replace(/^\[|\]$/g, '');
        if (!open && net.isIP(host) && isPrivateAddress(host)) return reject(new Error('internal address refused'));
        const data = JSON.stringify(body);
        const req = (u.protocol === 'https:' ? https : http).request(u, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
            timeout: TIMEOUT_MS, signal: AbortSignal.timeout(TIMEOUT_MS), ...(open ? {} : { lookup: guardedLookup })
        }, res => {
            res.resume(); // redirects are not followed
            if (res.statusCode >= 200 && res.statusCode < 300) resolve(); else reject(new Error('HTTP ' + res.statusCode));
        });
        req.on('error', reject);
        req.end(data);
    });
}

async function post(url, body, form = false) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, form
            ? { method: 'POST', body: new URLSearchParams(body), signal: ctrl.signal }
            : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
    } finally {
        clearTimeout(t);
    }
}

export function sendToChannel(ch, payload) {
    const text = payload.text;
    if (ch.type === 'webhook') return postWebhook(ch.url, payload);
    if (ch.type === 'eitaa') return post(`${API.eitaa}/${ch.token}/sendMessage`, { chat_id: ch.chatId, text }, true);
    return post(`${API[ch.type]}/bot${ch.token}/sendMessage`, { chat_id: ch.chatId, text });
}

export function notifyChannels(camp, event, text) {
    const n = camp.notify || {};
    if (!Array.isArray(n.channels) || !n.channels.length) return;
    if (n.events && n.events[event] === false) return;
    const payload = { event, campId: camp.id, title: camp.title || '', text: `🏆 ${camp.title || ''}\n${text}` };
    for (const ch of n.channels) {
        sendToChannel(ch, payload).catch(e => console.warn(`[notify] ${ch.type} failed for camp ${camp.id}: ${e.message}`));
    }
}

// Message headings in the competition's language (uiLang).
const HEADINGS = {
    stageResults: { fa: 'نتایج مرحله «{0}»:', en: 'Stage results “{0}”:', ar: 'نتائج المرحلة «{0}»:' },
    finalResults: { fa: 'نتایج نهایی:', en: 'Final results:', ar: 'النتائج النهائية:' }
};
export function notifyHeading(camp, key, arg = '') {
    const h = HEADINGS[key];
    return (h[camp.uiLang] || h.fa).replace('{0}', arg);
}

// Standings as a short message (top N).
export function standingsText(camp, n = 5) {
    const teams = [...camp.teams].sort((a, b) => b.score - a.score).slice(0, n);
    const medals = ['🥇', '🥈', '🥉'];
    return teams.map((t, i) => `${medals[i] || (i + 1) + '.'} ${t.name}: ${t.score}`).join('\n');
}
