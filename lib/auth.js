// Password hashing and signed session tokens (no external dependencies).
import crypto from 'crypto';
import { promisify } from 'util';

// Async scrypt runs on the libuv thread pool, so hashing never blocks other requests.
const scrypt = promisify(crypto.scrypt);

const SCRYPT_PREFIX = 'scrypt$';

// A fixed salt (derived from a server secret) is only used for the superadmin password from the
// environment, so that every server instance computes the same hash.
export async function hashPassword(plain, fixedSalt) {
    const salt = fixedSalt || crypto.randomBytes(16).toString('hex');
    const hash = (await scrypt(String(plain), salt, 32)).toString('hex');
    return `${SCRYPT_PREFIX}${salt}$${hash}`;
}

export function isHashed(stored) {
    return typeof stored === 'string' && stored.startsWith(SCRYPT_PREFIX);
}

function safeEqual(a, b) {
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Accepts hashed passwords and (legacy) plain-text ones stored before hashing was introduced.
export async function verifyPassword(plain, stored) {
    if (!stored || typeof plain !== 'string' || plain === '') return false;
    if (isHashed(stored)) {
        const [, salt, hash] = stored.split('$');
        const candidate = (await scrypt(plain, salt, 32)).toString('hex');
        return safeEqual(candidate, hash);
    }
    // A bcrypt hash from the former PHP edition (imported backup) cannot be verified here: never treat it as plain text.
    if (/^\$2[aby]\$/.test(stored)) return false;
    return safeEqual(plain, stored);
}

// Takes as long as checking a real password, so the answer time does not tell which usernames exist.
let decoyHash = null;
export async function verifyDecoy(plain) {
    decoyHash ||= hashPassword(crypto.randomBytes(16).toString('hex'));
    await verifyPassword(typeof plain === 'string' && plain ? plain : 'x', await decoyHash);
    return false;
}

// ---- Two-step sign-in (TOTP, RFC 6238: Google Authenticator and similar apps) ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
    return Array.from(crypto.randomBytes(32), b => B32[b & 31]).join('');
}
export function totpCode(secret, step) {
    let bits = '';
    for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0');
    const key = Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2)));
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(step));
    const h = crypto.createHmac('sha1', key).update(msg).digest();
    return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
// Returns the matching time step (one step of clock drift allowed) or 0.
export function verifyTotp(secret, code) {
    const now = Math.floor(Date.now() / 30000);
    const c = String(code || '').replace(/\D/g, '');
    return [now, now - 1, now + 1].find(s => safeEqual(totpCode(secret, s), c)) || 0;
}

export function randomPassword(len = 12) {
    return crypto.randomBytes(len).toString('base64url').slice(0, len);
}

export function randomSecret() {
    return crypto.randomBytes(32).toString('hex');
}

function sign(data, secret) {
    return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function createToken(payload, secret, ttlSeconds = 12 * 3600) {
    const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
    return `${body}.${sign(body, secret)}`;
}

export function verifyToken(token, secret) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [body, sig] = token.split('.');
    if (!safeEqual(sig, sign(body, secret))) return null;
    try {
        const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
        return payload;
    } catch (e) {
        return null;
    }
}

// Very small in-memory brute-force limiter for login endpoints.
export function createRateLimiter({ max = 10, windowMs = 5 * 60 * 1000 } = {}) {
    const hits = new Map();
    return {
        check(key) {
            const now = Date.now();
            if (hits.size > 5000) {
                for (const [k, r] of hits) if (now - r.start > windowMs) hits.delete(k);
            }
            const rec = hits.get(key);
            if (!rec || now - rec.start > windowMs) {
                hits.set(key, { start: now, count: 1 });
                return true;
            }
            rec.count++;
            return rec.count <= max;
        },
        // A successful attempt does not count, but it does not clear the failed ones either.
        refund(key) { const rec = hits.get(key); if (rec && rec.count > 0) rec.count--; },
        reset(key) { hits.delete(key); }
    };
}
