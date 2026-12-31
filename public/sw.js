// Service worker: keeps the app shell available offline. API calls are never cached.
const CACHE = 'simcamp-shell-v13';
const MEDIA_CACHE = 'simcamp-media-v1';
const SHELL = [
    './', 'operator.html', 'board.html', 'superadmin.html', 'results.html', 'team.html', 'live.html', 'register.html', 'analysis.html',
    'style.css?v=24', 'i18n.js', 'lang/en.js', 'lang/ar.js', 'common.js', 'icons.js', 'features.js', 'cards.js', 'share-image.js', 'advanced.js', 'operator-features.js', 'draw-console.js', 'draw-board.js', 'tooltip.js', 'validateRealTime.js?v=5',
    // operator.html
    'operator/boot.js', 'operator/dashboard.js', 'operator/field-config.js', 'operator/field-score.js', 'operator/field-stages.js',
    'operator/field-teams.js', 'operator/help.js', 'operator/helpers.js', 'operator/judges-table.js', 'operator/manage.js',
    'operator/operator.css', 'operator/profile.js', 'operator/ranking.js', 'operator/session.js', 'operator/settings-media.js',
    'operator/settings.js', 'operator/snapshot.js', 'operator/stage-scores.js', 'operator/state.js', 'operator/team-logs.js',
    'operator/theme.js',
    'operator/crew-tools.js', 'operator/desk.js', 'operator/inbox.js', 'operator/referee.js', 'operator/turns.js',
    // superadmin.html
    'superadmin-page/backups.js', 'superadmin-page/boot.js', 'superadmin-page/camps.js', 'superadmin-page/excel-import.js', 'superadmin-page/form-link.js',
    'superadmin-page/form-media.js', 'superadmin-page/form-rows.js', 'superadmin-page/form-tags.js', 'superadmin-page/form.js', 'superadmin-page/global-settings.js',
    'superadmin-page/help.js', 'superadmin-page/helpers.js', 'superadmin-page/session.js', 'superadmin-page/state.js', 'superadmin-page/superadmin.css',
    'superadmin-page/theme.js', 'superadmin-page/people.js', 'superadmin-page/wizard.js',
    // board.html
    'board/board.css', 'board/boot.js', 'board/ceremony.js', 'board/effects.js', 'board/helpers.js',
    'board/info-bar.js', 'board/live.js', 'board/panels.js', 'board/screen.js', 'board/splash.js',
    'board/state.js', 'board/table.js', 'board/theme.js',
    // index.html
    'landing/landing.css', 'landing/landing.js', 'landing/img/logo.webp',
    'favicon.svg', 'favicon.png', 'icon-192.png', 'manifest.webmanifest',
    'vendor/lucide-1.61.0.min.js', 'vendor/canvas-confetti-1.9.4.js', 'vendor/html2canvas-1.4.1.min.js',
    'vendor/qrcode-generator-1.4.4.js', 'vendor/vazirmatn/Vazirmatn-font-face.css',
    'vendor/vazirmatn/fonts/webfonts/Vazirmatn-Regular.woff2', 'vendor/vazirmatn/fonts/webfonts/Vazirmatn-Bold.woff2'
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== MEDIA_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function isApi(url) {
    const p = url.pathname;
    return /\/api(\/|$)|\/login$|\/setup$|\/superadmin\//.test(p) || url.searchParams.has('action') || p.endsWith('.zip');
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    // Uploaded images never change (the name is the hash of the content): cache first.
    if (/\/media\/[a-f0-9]{32}\.\w+$/.test(url.pathname)) {
        event.respondWith(caches.open(MEDIA_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
            if (res.ok) c.put(req, res.clone());
            return res;
        }))));
        return;
    }
    if (isApi(url)) return;

    // Pages: network first (always fresh), cached copy when offline.
    if (req.mode === 'navigate' || req.destination === 'document') {
        event.respondWith(
            fetch(req).then(res => {
                const copy = res.clone();
                caches.open(CACHE).then(c => c.put(url.pathname, copy));
                return res;
            }).catch(() => caches.match(url.pathname).then(r => r || caches.match('operator.html')))
        );
        return;
    }
    // Static files: network first so updates arrive immediately; cached copy when offline.
    event.respondWith(
        fetch(req).then(res => {
            if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
            return res;
        }).catch(() => caches.match(req))
    );
});
