// First letter of a name, shown where there is no logo.
function monogram(name) { return [...String(name || '').trim()][0] || ''; }

// Shared helpers for all pages: HTML escaping, session token handling and image compression.
(function () {
    // Escape text before putting it into innerHTML / HTML attributes.
    window.esc = function (value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    // A JS string literal that is safe inside an HTML attribute, e.g. onclick="fn(${jsArg(x)})".
    window.jsArg = function (value) {
        return window.esc(JSON.stringify(String(value === undefined || value === null ? '' : value)));
    };

    // Only allow image sources that cannot run script.
    window.safeUrl = function (url) {
        const u = String(url || '').trim();
        if (!u) return '';
        if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(u)) return u;
        if (/^(https?:)?\/\//i.test(u) || /^[\w\-./%?=&#]+$/.test(u)) return u;
        return '';
    };

    // CSS colour values coming from data.
    window.safeColor = function (color, fallback) {
        const c = String(color || '').trim();
        return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$/i.test(c) ? c : (fallback || '#ffffff');
    };

    // ---- Team colours as row backgrounds with readable text (contrast at least 4.5:1) ----
    const parseHex = c => {
        let h = String(c || '').trim().replace(/^#/, '');
        if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, x => x + x);
        return /^[0-9a-f]{6}/i.test(h) ? [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) : [59, 130, 246];
    };
    const luminance = rgb => {
        const [r, g, b] = rgb.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // 'strong': under white text (live board); 'soft': under dark text (operator list in the light theme).
    window.rowTint = function (color, kind) {
        let rgb = parseHex(color);
        if (kind === 'soft') rgb = rgb.map(v => v * 0.25 + 255 * 0.75);
        else for (let i = 0; i < 30 && 1.05 / (luminance(rgb) + 0.05) < 4.8; i++) rgb = rgb.map(v => v * 0.94);
        return `rgb(${rgb.map(v => Math.round(v)).join(', ')})`;
    };
    window.reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

    // ---- Session token (sent as X-Auth-Token on same-origin requests) ----
    const storageKey = () => window.AUTH_STORAGE_KEY || 'auth_token';
    window.Auth = {
        get() { try { return sessionStorage.getItem(storageKey()) || localStorage.getItem(storageKey()) || ''; } catch (e) { return ''; } },
        // remember: true keeps the sign-in after the tab is closed, false only for this tab; left out: as it was.
        set(token, remember) {
            try {
                const kept = localStorage.getItem(storageKey()), tab = sessionStorage.getItem(storageKey());
                const keep = remember === undefined ? !!kept && (!tab || tab === kept) : remember;
                if (keep) localStorage.setItem(storageKey(), token); else if (remember === false) localStorage.removeItem(storageKey());
                sessionStorage.setItem(storageKey(), token);
            } catch (e) { /* ignore */ }
        },
        clear() { try { sessionStorage.removeItem(storageKey()); localStorage.removeItem(storageKey()); } catch (e) { /* ignore */ } }
    };

    // The app may live in a sub-folder (example.com/camp): "/api/..." and "/media/..." are written as if
    // it were at the root, and get the folder's name here.
    const BASE = window.location.pathname.replace(/\/[^/]*$/, '');
    window.appPath = u => (BASE && typeof u === 'string' && /^\/(?!\/)/.test(u) && !u.startsWith(BASE + '/') ? BASE + u : u);
    window.parseState = text => JSON.parse(BASE ? text.split('"/media/').join(`"${BASE}/media/`) : text);

    const originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        if (BASE) {
            input = window.appPath(input);
            if (init && typeof init.body === 'string') init = Object.assign({}, init, { body: init.body.split(`"${BASE}/media/`).join('"/media/') });
        }
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const sameOrigin = !/^[a-z]+:\/\//i.test(url) || url.startsWith(window.location.origin);
        const token = window.Auth.get();
        if (sameOrigin && token) {
            init = Object.assign({}, init);
            const headers = new Headers(init.headers || {});
            if (!headers.has('X-Auth-Token')) headers.set('X-Auth-Token', token);
            init.headers = headers;
        }
        return originalFetch(input, init).then(res => {
            if (res.status === 401 && sameOrigin && token && typeof window.onAuthExpired === 'function') {
                window.onAuthExpired();
            }
            // Long events: the server renews an ageing session, so nobody is logged out mid-match.
            const fresh = sameOrigin && token && res.headers.get('X-New-Token');
            if (fresh && window.Auth.get() === token) window.Auth.set(fresh);
            if (BASE && sameOrigin) res.json = () => res.text().then(window.parseState);
            return res;
        });
    };

    // ---- Images: downscale before storing them as data URLs (keeps the camp document small) ----
    window.compressImageFile = function (file, maxDim, quality) {
        maxDim = maxDim || 800;
        quality = quality || 0.82;
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(reader.error);
            reader.onload = () => {
                const dataUrl = reader.result;
                // Vector / animated images are kept as they are.
                if (/^data:image\/(svg\+xml|gif)/i.test(dataUrl)) return resolve(dataUrl);
                const img = new Image();
                img.onerror = () => resolve(dataUrl);
                img.onload = () => {
                    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                    const webp = canvas.toDataURL('image/webp', quality);
                    const out = webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
                    resolve(out.length < dataUrl.length ? out : dataUrl);
                };
                img.src = dataUrl;
            };
            reader.readAsDataURL(file);
        });
    };

    // Parse a JSON response and turn HTTP errors into rejected promises with the server's message.
    window.jsonOrThrow = function (res) {
        return res.json().catch(() => ({})).then(data => {
            if (!res.ok || data.success === false || data.status === 'error') {
                const err = new Error(data.message || data.error || ('HTTP ' + res.status));
                err.status = res.status;
                err.data = data;
                throw err;
            }
            return data;
        });
    };
})();

// Asks load() again and again: every `ms`, slower (up to 8x) while the server is busy or away, not in a
// background tab, and never two at once. load() returns a promise; a rejection means "slow down".
window.pollEvery = function (load, ms) {
    let wait = ms;
    const spread = () => wait * (0.85 + Math.random() * 0.3); // many phones must not ask in the same instant
    const tick = () => {
        if (document.hidden) return setTimeout(tick, ms);
        Promise.resolve().then(load).then(() => { wait = ms; }, () => { wait = Math.min(ms * 8, wait * 2); }).then(() => setTimeout(tick, spread()));
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load().catch(() => {}); });
    tick();
};

// One CSV cell: quoted, and text that a spreadsheet would treat as a formula is neutralised.
window.csvCell = function (value) {
    let v = String(value === undefined || value === null ? '' : value);
    if (/^[=+@\t\r]/.test(v) || /^-[^\d.]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
};

// ---------------------------------------------------------------------------
// Digits: Persian / Arabic keyboards type ۰-۹ / ٠-٩, which number fields reject.
// ---------------------------------------------------------------------------
window.toEnDigits = function (value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/٬/g, '')
        .replace(/٫/g, '.')
        // "1,000" is a thousand; "1,5" is one and a half.
        .replace(/(^|[^\d.,])([1-9]\d{0,2}(?:,\d{3})+)(?![\d,])/g, (m, pre, n) => pre + n.replace(/,/g, ''))
        .replace(/,/g, '.')
        .replace(/[−–]/g, '-');
};

// "۵، ۱۰, 15" -> ['5', '10', '15'] (lists of numbers typed with any digits and separators).
window.numberList = function (value) {
    return toEnDigits(String(value === undefined || value === null ? '' : value).replace(/[,،;؛\n]+/g, ' ')).split(/\s+/).filter(Boolean);
};

// Number in the camp's digit style (fa: ۱۲۳, en: 123); decimals kept up to 2 places.
window.fmtNum = function (n, lang) {
    const num = typeof n === 'number' ? Math.round(n * 100) / 100 : n;
    const s = String(num === undefined || num === null ? '' : num);
    return (lang || 'fa') === 'fa' ? s.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]).replace('.', '٫') : s;
};

(function () {
    // Numeric inputs become text inputs with a numeric keyboard, so Persian digits can be typed
    // and are converted on the fly.
    function upgradeNumberInput(el) {
        if (el.dataset.numUpgraded) return;
        el.dataset.numUpgraded = '1';
        const step = el.getAttribute('step');
        const min = el.getAttribute('min');
        el.type = 'text';
        el.setAttribute('inputmode', (step && step !== '1') || (min && parseFloat(min) < 1) ? 'decimal' : 'numeric');
        el.setAttribute('autocomplete', 'off');
    }
    function upgradeAll(root) {
        (root.querySelectorAll ? root : document).querySelectorAll('input[type="number"]').forEach(upgradeNumberInput);
    }
    document.addEventListener('input', e => {
        const el = e.target;
        if (!(el instanceof HTMLInputElement) || el.type === 'password') return;
        if (el.dataset.numUpgraded || /numeric|decimal/.test(el.getAttribute('inputmode') || '')) {
            if (!el.value) delete el.dataset.comma;
            if (el.value.includes(',')) el.dataset.comma = '1';
            let fixed = toEnDigits(el.value);
            // Typed one key at a time, "1,000" passes through "1.000": still a thousand, not one.
            if (el.dataset.comma && /^-?[1-9]\d{0,2}\.\d{3}$/.test(fixed)) { fixed = fixed.replace('.', ''); }
            if (fixed !== el.value) {
                const pos = el.selectionStart;
                el.value = fixed;
                try { el.setSelectionRange(pos, pos); } catch (err) { /* ignore */ }
            }
        }
    }, true);

    // ---------------------------------------------------------------------------
    // Accessibility: dialogs, labels, Esc to close, focus trap and restore.
    // ---------------------------------------------------------------------------
    function labelControls(root) {
        const scope = root.querySelectorAll ? root : document;
        scope.querySelectorAll('button:not([aria-label]), a.icon-btn:not([aria-label]), .close-btn:not([aria-label])').forEach(b => {
            const text = (b.textContent || '').replace(/[×✕\s]/g, '');
            if (!text) b.setAttribute('aria-label', b.getAttribute('title') || 'بستن');
        });
        scope.querySelectorAll('.close-btn').forEach(b => {
            if (!b.hasAttribute('role')) { b.setAttribute('role', 'button'); b.setAttribute('tabindex', '0'); }
        });
        scope.querySelectorAll('input:not([aria-label]), select:not([aria-label]), textarea:not([aria-label])').forEach(i => {
            if (i.id && document.querySelector(`label[for="${i.id}"]`)) return;
            const ph = i.getAttribute('placeholder') || i.getAttribute('title');
            if (ph) i.setAttribute('aria-label', ph);
        });
        scope.querySelectorAll('.modal-overlay, #fieldJudgingModal').forEach(m => {
            m.setAttribute('role', 'dialog');
            m.setAttribute('aria-modal', 'true');
            const h = m.querySelector('h2, h3');
            if (h && !m.hasAttribute('aria-label')) m.setAttribute('aria-label', h.textContent.trim().slice(0, 80));
        });
    }

    function isShown(el) {
        if (!el || !el.isConnected) return false;
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
    }
    function openDialogs() {
        return [...document.querySelectorAll('.modal-overlay, #fieldJudgingModal')].filter(isShown)
            .sort((a, b) => (parseInt(getComputedStyle(a).zIndex) || 0) - (parseInt(getComputedStyle(b).zIndex) || 0));
    }
    window.topDialog = function () {
        const list = openDialogs();
        return list[list.length - 1] || null;
    };
    const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    document.addEventListener('keydown', e => {
        const dlg = topDialog();
        if (e.key === 'Escape' && dlg && dlg.id !== 'fieldJudgingModal') { // the referee screen is a page, not a dialog
            const closer = dlg.querySelector('.close-btn, [id$="CloseBtn"], button[onclick^="close"]');
            if (closer) { e.preventDefault(); closer.click(); }
        } else if (e.key === 'Tab' && dlg) {
            const items = [...dlg.querySelectorAll(FOCUSABLE)].filter(isShown);
            if (!items.length) return;
            const first = items[0], last = items[items.length - 1];
            if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
            else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('close-btn')) {
            e.preventDefault();
            e.target.click();
        }
    });

    // Move focus into a dialog when it opens and back to the opener when it closes.
    const lastOpener = new WeakMap();
    let wasOpen = new Set();
    function syncDialogFocus() {
        const now = new Set(openDialogs());
        now.forEach(d => {
            if (wasOpen.has(d)) return;
            lastOpener.set(d, document.activeElement);
            if (d.id !== 'fieldJudgingModal') BackNav.arm();
            setTimeout(() => {
                if (!isShown(d) || d.contains(document.activeElement)) return;
                // Touch screens: focus the dialog itself, so the keyboard does not pop up on every dialog.
                const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
                const box = d.querySelector('.modal-content') || d;
                let target = touch ? null : (d.querySelector('input:not([type="hidden"]):not([readonly]), select, textarea')
                    || [...d.querySelectorAll(FOCUSABLE)].find(x => !x.classList.contains('close-btn')));
                if (!target || !isShown(target)) { if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1'); target = box; }
                target.focus({ preventScroll: true });
            }, 60);
        });
        wasOpen.forEach(d => {
            if (now.has(d)) return;
            const opener = lastOpener.get(d);
            if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
        });
        wasOpen = now;
    }

    // Only DOM insertions and dialog visibility changes matter; ignore the board's frequent style animations.
    let pendingLabels = false, pendingFocus = false;
    const isDialog = n => n.nodeType === 1 && (n.classList.contains('modal-overlay') || n.id === 'fieldJudgingModal');
    const observer = new MutationObserver(muts => {
        let added = false, dialogChanged = false;
        for (const m of muts) {
            if (m.type === 'childList' && m.addedNodes.length) {
                m.addedNodes.forEach(n => { if (n.nodeType === 1) { added = true; upgradeAll(n); if (n.matches && n.matches('input[type="number"]')) upgradeNumberInput(n); } });
            } else if (m.type === 'attributes' && isDialog(m.target)) {
                dialogChanged = true;
            }
        }
        if (added && !pendingLabels) {
            pendingLabels = true;
            setTimeout(() => { pendingLabels = false; labelControls(document); }, 250);
        }
        if ((added || dialogChanged) && !pendingFocus) {
            pendingFocus = true;
            requestAnimationFrame(() => { pendingFocus = false; syncDialogFocus(); });
        }
    });
    function start() {
        upgradeAll(document);
        labelControls(document);
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// ---------------------------------------------------------------------------
// Unsaved changes guard for long forms (camp setup, settings).
// ---------------------------------------------------------------------------
window.FormGuard = (function () {
    const dirty = new Set();
    function mark(e) {
        const host = e.target.closest && e.target.closest('[data-guard]');
        if (host) dirty.add(host.getAttribute('data-guard'));
    }
    document.addEventListener('input', mark, true);
    document.addEventListener('change', mark, true);
    window.addEventListener('beforeunload', e => {
        if (!dirty.size) return;
        e.preventDefault();
        e.returnValue = '';
    });
    return {
        // Call after (re)filling a form so that programmatic values do not count as edits.
        reset(name) { dirty.delete(name); },
        touch(name) { dirty.add(name); },
        isDirty(name) { return dirty.has(name); },
        async confirmDiscard(name) {
            if (!dirty.has(name)) return true;
            if (!await uiConfirm('تغییرات ذخیره‌نشده از بین می‌رود. آیا مطمئن هستید؟', { ok: 'خروج بدون ذخیره', danger: true })) return false;
            dirty.delete(name);
            return true;
        }
    };
})();

// ---------------------------------------------------------------------------
// Connection status pill: online / offline / stale data, and pending offline actions.
// ---------------------------------------------------------------------------
window.ConnectionStatus = (function () {
    let lastOk = 0, failing = false, el = null, pendingCount = 0, failedCount = 0, staleAfter = 12000;
    function render() {
        if (!el) return;
        const online = navigator.onLine !== false;
        const age = lastOk ? Math.round((Date.now() - lastOk) / 1000) : null;
        let cls = 'ok', text;
        if (!online) { cls = 'bad'; text = 'اینترنت قطع است'; }
        else if (failing || (lastOk && Date.now() - lastOk > staleAfter)) { cls = 'warn'; text = 'اتصال به سرور برقرار نیست'; }
        else if (!lastOk) { cls = 'warn'; text = 'در حال اتصال…'; }
        else text = age < 3 ? 'به‌روز' : `به‌روزرسانی ${fmtNum(age)} ثانیه پیش`;
        if (lastOk && cls !== 'ok') text += ` — آخرین داده: ${fmtNum(age)} ثانیه پیش`;
        el.className = 'conn-status conn-' + cls + (el.dataset.extra ? ' ' + el.dataset.extra : '');
        el.querySelector('.conn-text').textContent = text;
        const pend = el.querySelector('.conn-pending');
        pend.textContent = pendingCount ? `${fmtNum(pendingCount)} مورد در صف ارسال` : '';
        pend.style.display = pendingCount ? '' : 'none';
        const bad = el.querySelector('.conn-failed');
        bad.textContent = failedCount ? `${fmtNum(failedCount)} مورد ثبت نشد — بررسی` : '';
        bad.style.display = failedCount ? '' : 'none';
        bad.setAttribute('aria-label', bad.textContent || '—');
        // A calm "ok" sign is hidden on small screens; refused scores must stay in sight.
        if (failedCount) { el.classList.replace('conn-ok', 'conn-warn'); el.classList.add('has-failed'); }
        el.setAttribute('aria-label', text + (pendingCount ? ` — ${pendingCount} مورد در صف ارسال` : ''));
    }
    return {
        mount(opts) {
            opts = opts || {};
            if (opts.staleAfter) staleAfter = opts.staleAfter;
            el = document.createElement('div');
            el.className = 'conn-status';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            el.innerHTML = '<span class="conn-dot"></span><span class="conn-text"></span><span class="conn-pending" style="display:none"></span><button type="button" class="conn-failed" style="display:none"></button>';
            el.querySelector('.conn-failed').onclick = () => OfflineQueue.showFailed();
            if (opts.className) el.dataset.extra = opts.className;
            (opts.parent || document.body).appendChild(el);
            window.addEventListener('online', render);
            window.addEventListener('offline', render);
            setInterval(render, 1000);
            render();
            return el;
        },
        ok() { lastOk = Date.now(); failing = false; render(); },
        fail() { failing = true; render(); },
        setPending(n) { pendingCount = n; render(); },
        setFailed(n) { failedCount = n; render(); },
        show(v) { if (el) el.style.display = v ? '' : 'none'; }
    };
})();

// ---------------------------------------------------------------------------
// Offline queue for scoring requests (they are idempotent on the server). A score is never dropped:
// it stays in the queue while the server cannot take it, and one the server refuses goes to a
// "not recorded" list that the referee can retry or delete.
// ---------------------------------------------------------------------------
window.OfflineQueue = (function () {
    let key = 'offline_queue';
    let flushing = null, waitUntil = 0;
    const read = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
    const load = () => read(key);
    const failed = () => read(key + '_failed');
    function save(q) { write(key, q); ConnectionStatus.setPending(q.length); }
    function saveFailed(q) { write(key + '_failed', q); ConnectionStatus.setFailed(q.length); }
    // Worth trying again later: no network, server busy or restarting, or the session ended (sent after the next login).
    const temporary = status => status === 401 || status === 408 || status === 429 || status >= 500;
    function post(item) {
        const body = item.at ? Object.assign({}, item.body, { ageMs: Math.max(0, Date.now() - item.at) }) : item.body;
        return fetch(item.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    async function run() {
        let q = load();
        while (q.length && Date.now() >= waitUntil) {
            const item = q[0];
            let res;
            try { res = await post(item); } catch (e) { return; } // still offline
            if (temporary(res.status)) {
                if (res.status === 429) waitUntil = Date.now() + Math.min(60, parseInt(res.headers.get('Retry-After'), 10) || 15) * 1000;
                return;
            }
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                const why = data.message || data.error || String(res.status);
                saveFailed(failed().concat([Object.assign({}, item, { why })]));
                if (window.showToast) showToast(`ارسال «${item.label || 'امتیاز'}» انجام نشد: ${why}`, 'error');
            }
            q = load().filter(x => x.qid !== item.qid);
            save(q);
            if (res.ok && typeof OfflineQueue.onSent === 'function') OfflineQueue.onSent(item);
        }
    }
    function flush() {
        if (!flushing) flushing = run().finally(() => { flushing = null; });
        return flushing;
    }
    window.addEventListener('online', () => { waitUntil = 0; flush(); });
    setInterval(() => { if (load().length) flush(); }, 10000);
    return {
        init(storageKey) { key = storageKey; ConnectionStatus.setPending(load().length); ConnectionStatus.setFailed(failed().length); flush(); },
        size() { return load().length; },
        items() { return load(); },
        // Sends now; when the server cannot be reached the request is stored and retried later.
        async send(url, body, label) {
            const item = { qid: 'q' + Date.now() + Math.random().toString(36).slice(2, 7), url, body, label };
            const keep = () => { save(load().concat([Object.assign(item, { at: Date.now() })])); return { success: true, queued: true }; };
            // Older scores go first, so a correction never overtakes the score it corrects.
            if (load().length) await flush();
            if (load().length) return keep();
            let res;
            try { res = await post(item); } catch (e) { return keep(); }
            return temporary(res.status) ? keep() : jsonOrThrow(res);
        },
        // Removes a not-yet-sent instant score (undo while offline). Returns true when it was still queued.
        cancel(clientLogId) {
            const q = load();
            const rest = q.filter(x => !(x.body && x.body.clientLogId === clientLogId));
            if (rest.length === q.length) return false;
            save(rest);
            return true;
        },
        // The scores the server refused: retry or delete them one by one.
        showFailed() {
            const list = failed();
            if (!list.length) { const m = document.getElementById('helpModal'); if (m) m.style.display = 'none'; return; }
            Help.show('امتیازهایی که ثبت نشدند', `<p class="manage-note">این موارد به سرور رسیدند ولی پذیرفته نشدند. بعد از رفع علت، دوباره بفرستید یا حذف کنید.</p>
                ${list.map(x => `<div class="failed-item"><div><b>${esc(x.label || 'امتیاز')}</b><div class="manage-note">${esc(x.why)}</div></div>
                    <button type="button" data-retry="${esc(x.qid)}">ارسال دوباره</button><button type="button" class="btn-danger" data-drop="${esc(x.qid)}">حذف</button></div>`).join('')}`, { ok: 'بستن' });
            const m = document.getElementById('helpModal');
            const take = qid => { const it = failed().find(x => x.qid === qid); saveFailed(failed().filter(x => x.qid !== qid)); return it; };
            m.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => {
                const it = take(b.dataset.retry);
                if (it) save(load().concat([it]));
                flush().then(() => OfflineQueue.showFailed());
            });
            m.querySelectorAll('[data-drop]').forEach(b => b.onclick = async () => {
                if (!await uiConfirm('این مورد حذف شود؟', { ok: 'حذف', danger: true })) return;
                take(b.dataset.drop);
                OfflineQueue.showFailed();
            });
        },
        flush
    };
})();

// ---------------------------------------------------------------------------
// Dialogs in the look of the app, instead of the browser's alert / confirm / prompt (which stop
// every timer and live update of the page while they are open). All return promises.
// ---------------------------------------------------------------------------
(function () {
    let chain = Promise.resolve();
    function open(text, opts) {
        return new Promise(resolve => {
            const back = document.activeElement;
            const m = document.createElement('div');
            m.className = 'modal-overlay ui-dialog';
            m.setAttribute('role', opts.kind === 'alert' ? 'alertdialog' : 'dialog');
            m.setAttribute('aria-modal', 'true');
            m.setAttribute('aria-label', String(text).split('\n')[0].slice(0, 80));
            m.innerHTML = `<form class="modal-content glass ui-dialog-box" novalidate><p class="ui-dialog-text"></p>
                ${opts.kind === 'prompt' ? '<input class="ui-dialog-input settings-input">' : ''}
                <div class="ui-dialog-actions"><button type="submit" class="ui-dialog-ok ${opts.danger ? 'btn-danger' : 'btn-primary'}"></button>
                ${opts.kind === 'alert' ? '' : '<button type="button" class="ui-dialog-cancel" id="uiDialogCloseBtn">انصراف</button>'}</div></form>`;
            m.querySelector('.ui-dialog-text').textContent = text;
            const okBtn = m.querySelector('.ui-dialog-ok');
            okBtn.textContent = opts.ok || (opts.kind === 'confirm' ? 'بله' : (opts.kind === 'prompt' ? 'تأیید' : 'متوجه شدم'));
            const input = m.querySelector('.ui-dialog-input');
            if (input) {
                input.type = opts.password ? 'password' : 'text';
                input.autocomplete = opts.password ? (opts.password === 'current' ? 'current-password' : 'new-password') : 'off';
                if (opts.ltr) input.dir = 'ltr';
                if (opts.numeric) input.setAttribute('inputmode', 'numeric');
                input.value = opts.value || '';
                input.setAttribute('aria-label', String(text).split('\n')[0]);
            }
            const close = v => {
                m.remove();
                document.removeEventListener('keydown', keys, true);
                if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
                resolve(v);
            };
            const cancelled = opts.kind === 'prompt' ? null : false;
            const keys = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(cancelled); } };
            document.addEventListener('keydown', keys, true);
            m.querySelector('form').addEventListener('submit', e => { e.preventDefault(); close(opts.kind === 'prompt' ? input.value : true); });
            const c = m.querySelector('.ui-dialog-cancel');
            if (c) c.onclick = () => close(cancelled);
            document.body.appendChild(m);
            m.style.display = 'flex';
            (input || (opts.danger && c) || okBtn).focus();
            if (input && input.value) input.select();
        });
    }
    // One at a time, in the order they were asked.
    const ask = (text, opts) => { const p = chain.then(() => open(text, opts)); chain = p.catch(() => {}); return p; };
    window.uiAlert = (text, opts) => ask(text, Object.assign({ kind: 'alert' }, opts));
    window.uiConfirm = (text, opts) => ask(text, Object.assign({ kind: 'confirm' }, opts));
    window.uiPrompt = (text, value, opts) => ask(text, Object.assign({ kind: 'prompt', value }, opts));
    // A new password typed twice; null when cancelled or not acceptable.
    window.uiNewPassword = async function (label) {
        const p1 = await uiPrompt(label + ' (حداقل ۶ کاراکتر):', '', { password: 'new' });
        if (p1 === null) return null;
        if (p1.length < 6) { showToast('رمز عبور باید حداقل ۶ کاراکتر باشد.', 'error'); return null; }
        const p2 = await uiPrompt('تکرار رمز عبور جدید:', '', { password: 'new' });
        if (p2 === null) return null;
        if (p1 !== p2) { showToast('تکرار رمز عبور مطابقت ندارد.', 'error'); return null; }
        return p1;
    };
})();

// Bottom toast with an "undo" button and a countdown.
window.undoToast = function (text, onUndo, seconds) {
    let left = seconds || 8;
    document.querySelectorAll('.undo-toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'undo-toast';
    t.setAttribute('role', 'status');
    t.innerHTML = '<span class="undo-toast-text"></span><button type="button" class="undo-toast-btn"></button>';
    t.querySelector('.undo-toast-text').textContent = text;
    const btn = t.querySelector('.undo-toast-btn');
    const label = () => { btn.textContent = `لغو (${fmtNum(left)})`; };
    label();
    document.body.appendChild(t);
    const timer = setInterval(() => { left--; if (left <= 0) close(); else label(); }, 1000);
    function close() { clearInterval(timer); t.classList.add('hide'); setTimeout(() => t.remove(), 300); }
    btn.onclick = () => { close(); onUndo(); };
    return { close };
};

// A short message at the top of the page. Errors stay longer, but nothing covers the page for good.
window.showToast = function (msg, type = 'error') {
    const old = document.getElementById('floatingErrorToast');
    if (old) old.remove();
    const toast = document.createElement('div');
    toast.id = 'floatingErrorToast';
    toast.className = `floating-toast ${type}`;
    toast.setAttribute('role', type === 'success' ? 'status' : 'alert');
    toast.innerHTML = `<div class="toast-content">${esc(msg).replace(/\n/g, '<br>')}</div><button type="button" class="toast-close" aria-label="بستن">×</button>`;
    toast.querySelector('button').onclick = () => toast.remove();
    document.body.appendChild(toast);
    let timer = null;
    const start = () => { timer = setTimeout(() => toast.remove(), type === 'success' ? 4000 : 6000 + String(msg).length * 60); };
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', start);
    start();
};

// Shows / hides what is typed in the password box next to the button.
window.togglePassword = function (btn) {
    const input = btn.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
    btn.title = show ? 'پنهان کردن رمز' : 'نمایش رمز';
    btn.setAttribute('aria-label', btn.title);
};

// Elements that act as buttons (colours, profile picture) also work with the keyboard.
document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][tabindex]:not(button)')) { e.preventDefault(); e.target.click(); }
});

// Box under the list of stages in both settings forms: how a time stage gives points, except in a tiered
// camp (there every stage is ranked). The ladder is the same value as in the tiered section.
const ladderInputOf = listId => document.getElementById(listId === 'stagesList' ? 'tieredPointsLadder' : 'editTieredPointsLadder');
function timeScoringBox(listId, typeId) {
    const list = document.getElementById(listId);
    let box = list.parentElement.querySelector('.time-points-note');
    if (box) return box;
    box = document.createElement('div');
    box.className = 'time-points-note';
    box.innerHTML = `
        <label class="time-rank-on"><input type="checkbox"> <b>امتیاز مرحله زمانی از روی رتبه تیم‌ها</b></label>
        <label class="time-rank-ladder">امتیاز رتبه‌ها، از رتبه اول به بعد: <input type="text" class="settings-input" dir="ltr"></label>
        <p class="time-rank-text"></p>`;
    list.after(box);
    const update = () => window.noteTimeStages(listId, typeId);
    document.getElementById(typeId).addEventListener('change', update);
    list.addEventListener('change', update);
    box.querySelector('[type=checkbox]').addEventListener('change', update);
    box.querySelector('[type=text]').addEventListener('input', e => { ladderInputOf(listId).value = e.target.value; });
    return box;
}
window.noteTimeStages = function (listId, typeId) {
    const box = timeScoringBox(listId, typeId), on = box.querySelector('[type=checkbox]').checked;
    box.hidden = document.getElementById(typeId).value === 'tiered' || ![...document.querySelectorAll(`#${listId} .stage-unit-select`)].some(s => s.value.startsWith('time'));
    box.querySelector('.time-rank-ladder').hidden = !on;
    box.querySelector('[type=text]').value = ladderInputOf(listId).value;
    box.querySelector('.time-rank-text').textContent = on
        ? 'با ثبت هر زمان، رتبه‌ها و امتیاز کل خودکار حساب می‌شود. تیم‌های هم‌زمان امتیاز برابر می‌گیرند؛ «عدم اتمام» و رتبه‌های بعد از آخرین عدد، صفر.'
        : 'خاموش: ثانیه‌ها همان‌طور که هست به امتیاز کل اضافه می‌شود (زمان بیشتر = امتیاز بیشتر).';
};
window.setTimeScoring = function (listId, typeId, mode) {
    timeScoringBox(listId, typeId).querySelector('[type=checkbox]').checked = mode === 'rank';
    window.noteTimeStages(listId, typeId);
};
window.timeScoringOf = listId => (document.getElementById(listId).parentElement.querySelector('.time-points-note [type=checkbox]').checked ? 'rank' : 'seconds');

// Clicking beside a dialog closes it, unless something was typed in it.
window.closeOnBackdrop = function (m) {
    m.addEventListener('input', () => { m.dataset.typed = '1'; });
    m.addEventListener('click', e => { if (e.target === m && !m.dataset.typed) m.style.display = 'none'; });
};

// The "back" button of phones closes what is open on the page instead of leaving it.
// One extra history entry is kept while something is open; a page adds its own steps with BackNav.handler
// (returns true when it went one step back) and calls BackNav.arm() when it opens one.
window.BackNav = {
    handler: null,
    arm() { if (!(history.state && history.state.step)) history.pushState({ step: 1 }, ''); }
};
window.addEventListener('popstate', () => {
    const dlg = topDialog();
    let handled = false;
    if (dlg && dlg.id !== 'fieldJudgingModal') {
        const closer = dlg.querySelector('.close-btn, [id$="CloseBtn"], .ui-dialog-ok, button[onclick^="close"]');
        if (closer) { closer.click(); handled = true; }
    } else if (BackNav.handler) handled = BackNav.handler();
    // More may be open underneath (or a question about unsaved changes): the next "back" is for that.
    if (handled) setTimeout(() => { const d = topDialog(); if (d && d.id !== 'fieldJudgingModal') BackNav.arm(); }, 80);
});

window.newClientLogId = function () {
    const r = (window.crypto && crypto.getRandomValues) ? Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('') : Math.random().toString(36).slice(2) + Date.now().toString(36);
    return 'log_c' + r;
};

// Pages with the round theme button in the top corner keep their content below it on phones.
document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.theme-toggle:not(.board-theme-toggle)')) document.body.classList.add('corner-controls');
});

// Styled file picker: fills the file name next to a .file-pick label.
document.addEventListener('change', e => {
    const i = e.target;
    if (!i || i.type !== 'file' || !i.closest('.file-pick')) return;
    const n = i.closest('.file-pick').querySelector('.file-name');
    if (n) n.textContent = i.files && i.files[0] ? i.files[0].name : '';
});

// ---------------------------------------------------------------------------
// Help dialog, clipboard and QR code
// ---------------------------------------------------------------------------
window.Help = {
    // opts.ok: label of the bottom button ('متوجه شدم' by default); false hides it (dialogs with their own buttons).
    show(title, html, opts) {
        opts = opts || {};
        let m = document.getElementById('helpModal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'helpModal';
            m.className = 'modal-overlay';
            m.style.zIndex = '20000';
            m.innerHTML = `<div class="modal-content glass help-content">
                <button type="button" class="close-btn" title="بستن" onclick="document.getElementById('helpModal').style.display='none'">&times;</button>
                <h2 class="help-title"></h2><div class="help-body"></div>
                <button type="button" class="help-ok" onclick="document.getElementById('helpModal').style.display='none'">متوجه شدم</button></div>`;
            closeOnBackdrop(m);
            document.body.appendChild(m);
        }
        m.dataset.typed = '';
        m.querySelector('.help-title').textContent = title;
        m.querySelector('.help-body').innerHTML = html; // trusted, static help text
        const ok = m.querySelector('.help-ok');
        ok.style.display = opts.ok === false ? 'none' : '';
        ok.textContent = typeof opts.ok === 'string' ? opts.ok : 'متوجه شدم';
        m.style.display = 'flex';
    },
    // Shows the help automatically the first time this browser opens the page.
    once(key, title, html) {
        let seen = false;
        try { seen = localStorage.getItem('help_seen_' + key) === '1'; localStorage.setItem('help_seen_' + key, '1'); } catch (e) { seen = true; }
        if (!seen) setTimeout(() => Help.show(title, html), 600);
    }
};

window.copyText = function (text) {
    const done = () => window.showToast ? showToast('کپی شد', 'success') : null;
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done);
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } finally { ta.remove(); }
    return Promise.resolve();
};

// SVG markup of a QR code (needs vendor/qrcode-generator).
window.qrSvg = function (text, cellSize) {
    if (typeof qrcode !== 'function') return '';
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag(cellSize || 5, 8);
};

// Absolute URL of another page of this app (works from a sub-folder too).
window.appUrl = function (page) {
    const base = window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
    return window.location.origin + base + page;
};

// Remove a row of a form list (team / stage / user / history entry) after confirmation.
window.confirmRemoveItem = async function (btn, kind) {
    const item = btn.closest('.dynamic-item, .log-item');
    if (!item) return;
    const field = item.querySelector('.t-name, .stage-name-input, .u-user, input[type="text"]');
    const name = field && field.value ? field.value.trim() : '';
    const msgs = {
        team: `تیم «${name || 'بدون نام'}» حذف شود؟\nبا ذخیره، همه امتیازها و سوابق این تیم برای همیشه پاک می‌شود.`,
        stage: `مرحله «${name || 'بدون نام'}» حذف شود؟\nنمرات ثبت‌شده برای این مرحله دیگر نمایش داده نمی‌شوند.`,
        user: `کاربر «${name || 'بدون نام'}» حذف شود؟ این کاربر دیگر نمی‌تواند وارد شود.`,
        log: 'این ردیف از تاریخچه حذف شود؟ (پس از زدن «ذخیره تغییرات» اعمال می‌شود)'
    };
    if (!await uiConfirm(msgs[kind] || 'این مورد حذف شود؟', { ok: 'حذف', danger: true })) return;
    const guard = item.closest('[data-guard]');
    if (guard && window.FormGuard) FormGuard.touch(guard.getAttribute('data-guard'));
    item.remove();
};

// Score / time typed by a referee: "83.5", "۸۳٫۵", "1:23.5" (min:sec) or "1:02:03" (h:min:sec) -> number.
window.parseScoreInput = function (raw) {
    const v = toEnDigits(raw).trim();
    if (v === '') return NaN;
    if (v.includes(':')) {
        const parts = v.split(':').map(p => p.trim());
        if (parts.length > 3 || parts.some(p => p === '' || isNaN(Number(p)))) return NaN;
        return Math.round(parts.reduce((acc, p) => acc * 60 + Number(p), 0) * 100) / 100;
    }
    const n = Number(v);
    return isFinite(n) ? n : NaN;
};

// 83.45 -> "1:23.45"
window.formatSeconds = function (sec) {
    const total = Math.max(0, Number(sec) || 0);
    const m = Math.floor(total / 60);
    const s = total - m * 60;
    const sStr = s.toFixed(2).padStart(5, '0').replace(/\.00$/, '');
    return m > 0 ? `${m}:${sStr}` : String(Math.round(total * 100) / 100);
};

// Installable app + offline app shell (service worker needs HTTPS or localhost).
if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
