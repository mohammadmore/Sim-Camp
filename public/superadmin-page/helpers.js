// Small helpers: windows, toasts, icons, list order, downloads.

function showModal(id, displayType = 'flex') {
    const el = document.getElementById(id);
    if(el) {
        el.style.display = displayType;
        el.classList.remove('closing');
    }
}

function hideModal(id) {
    const el = document.getElementById(id);
    if(el) {
        el.classList.add('closing');
        setTimeout(() => {
            el.style.display = 'none';
            el.classList.remove('closing');
        }, 280);
    }
}


function showFloatingError(msg) {
    msg = msg.replace(/<span.*?onclick=".*?".*?>.*?<\/span>/gi, '');
    window.showToast(msg, 'error');
}

function refreshIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

function moveItemUp(btn) {
    const item = btn.closest('.dynamic-item') || btn.parentElement;
    if (item && item.previousElementSibling) {
        item.parentElement.insertBefore(item, item.previousElementSibling);
    }
}

function moveItemDown(btn) {
    const item = btn.closest('.dynamic-item') || btn.parentElement;
    if (item && item.nextElementSibling) {
        item.parentElement.insertBefore(item.nextElementSibling, item);
    }
}

function jumpTo(e, id) {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
