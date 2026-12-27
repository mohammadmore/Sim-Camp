// The screen itself: stays awake, full screen (button or the F key).

// Fullscreen + keep the screen awake while the board is shown on a TV
let wakeLock = null;

async function requestWakeLock() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* not allowed */ }
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestWakeLock(); });
['click', 'touchstart', 'keydown'].forEach(evt => window.addEventListener(evt, requestWakeLock, { once: true }));

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        (document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : Promise.reject()).catch(() => {});
    } else if (document.exitFullscreen) {
        document.exitFullscreen();
    }
    requestWakeLock();
}

document.addEventListener('fullscreenchange', () => {
    const b = document.getElementById('fullscreenBtn');
    if (b) { b.innerHTML = document.fullscreenElement ? '<i data-lucide="minimize"></i>' : '<i data-lucide="maximize"></i>'; refreshIcons(); }
    setTimeout(() => window.dispatchEvent(new Event('resize')), 200);
});

document.addEventListener('keydown', e => { if ((e.key === 'f' || e.key === 'F' || e.key === 'ب') && !e.ctrlKey && !e.metaKey) toggleFullscreen(); });
