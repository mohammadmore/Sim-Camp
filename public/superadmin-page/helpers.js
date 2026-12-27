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

window.showToast = function(msg, type = 'error') {
    let existing = document.getElementById('floatingErrorToast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'floatingErrorToast';
    toast.className = `floating-toast ${type}`;
    
    const content = document.createElement('div');
    content.className = 'toast-content';
    content.innerHTML = esc(msg).replace(/\n/g, '<br>');
    
    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast-close';
    closeBtn.innerHTML = '×';
    closeBtn.onclick = () => toast.remove();
    
    toast.appendChild(content);
    toast.appendChild(closeBtn);
    
    document.body.appendChild(toast);

    if (type === 'success') {
        setTimeout(() => {
            if(document.body.contains(toast)) toast.remove();
        }, 4000);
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
