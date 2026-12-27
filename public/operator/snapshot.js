// Picture of the board (once, or automatically).

let snapshotInterval = null;

function toggleAutoSnapshot(immediate = false) {
    const toggleEl = document.getElementById('autoSnapshotToggle');
    const isChecked = toggleEl ? toggleEl.checked : false;
    if (isChecked) {
        if (immediate) takeSnapshot();
        clearInterval(snapshotInterval);
        snapshotInterval = setInterval(takeSnapshot, 300000);
    } else {
        clearInterval(snapshotInterval);
        snapshotInterval = null;
    }
}

function takeSnapshot() {
    const board = document.getElementById('boardContainer');
    if(!board) return;
    html2canvas(board, {
        backgroundColor: document.documentElement.getAttribute('data-theme') === 'dark' ? '#0f172a' : '#4facfe',
        scale: 2,
        useCORS: true
    }).then(canvas => {
        const link = document.createElement('a');
        const now = new Date();
        const timeStr = now.getHours() + '-' + now.getMinutes() + '-' + now.getSeconds();
        link.download = 'scoreboard-snapshot-' + timeStr + '.jpg';
        link.href = canvas.toDataURL('image/jpeg', 1.0);
        link.click();
        const btn = document.querySelector('button[onclick="takeSnapshot()"]');
        if (btn) {
            const oldText = btn.innerHTML;
            btn.innerHTML = '<i data-lucide="check-circle" style="width: 18px; height: 18px; margin-left: 5px;"></i> ثبت شد'; if(typeof refreshIcons === 'function') refreshIcons();
            setTimeout(() => btn.innerHTML = oldText, 2000);
        }
    }).catch(err => uiAlert("خطا در ثبت تصویر: " + err));
}
