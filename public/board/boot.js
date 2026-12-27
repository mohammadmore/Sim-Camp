// Starts the board. Loaded last, when every other file is ready.

ConnectionStatus.mount({ staleAfter: 40000 });

if (!campId || !/^[A-Za-z0-9_-]{1,64}$/.test(campId)) {
    ConnectionStatus.show(false);
    showBoardMessage('<i data-lucide="link-2-off"></i>', 'لینک تابلو نامعتبر است.<br><small>لینک صحیح را از اپراتور مسابقه دریافت کنید.</small>');
} else {
    fetch('/api?action=info&id=' + campId).then(r => r.json()).then(d => {
        if (!d.success && !d.error) { // with an error: the server is busy or starting, and the board keeps trying
            stopLive();
            ConnectionStatus.show(false);
            showBoardMessage('<i data-lucide="search-x"></i>', 'مسابقه‌ای با این لینک پیدا نشد.<br><small>ممکن است حذف شده باشد یا لینک اشتباه باشد.</small>');
        }
    }).catch(() => {});

    const unlockAudio = () => { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); };
    ['click', 'touchstart', 'keydown'].forEach(evt => window.addEventListener(evt, unlockAudio, { once: true }));

    // Hide the cursor and the on-screen controls while nobody touches the board.
    let mouseTimer;
    function wakeUi() {
        document.body.style.cursor = 'default';
        document.body.classList.remove('ui-idle');
        clearTimeout(mouseTimer);
        mouseTimer = setTimeout(() => {
            document.body.style.cursor = 'none';
            document.body.classList.add('ui-idle');
        }, 3000);
    }
    ['mousemove', 'touchstart', 'keydown'].forEach(evt => document.addEventListener(evt, wakeUi, { passive: true }));
    wakeUi();
}

if (campId && /^[A-Za-z0-9_-]{1,64}$/.test(campId)) setTimeout(connectStream, 0);
