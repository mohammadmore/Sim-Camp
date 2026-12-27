// Trash, backup files and restoring them.

function trashRow(c) {
    const days = Math.max(0, Math.ceil((c.purgeAt - Date.now()) / 86400000));
    const when = new Date(c.deletedAt).toLocaleString(I18N.locale);
    return `<div class="trash-row">
                <div class="trash-info"><b>${esc(c.title || 'بدون عنوان')}</b>
                    <span class="trash-meta"><span>${esc(c.orgName || '-')}</span><bdi class="camp-id-tag" dir="ltr">${esc(c.id)}</bdi></span>
                    <span class="trash-meta"><span>حذف: ${esc(when)}</span><span>پاک‌شدن خودکار تا ${fmtNum(days)} روز دیگر</span></span></div>
                <div class="manage-row">
                    <button type="button" onclick="restoreCamp(${jsArg(c.id)})"><i data-lucide="rotate-ccw"></i> بازگرداندن</button>
                    <button type="button" class="camp-delete-btn btn-danger" onclick="purgeCamp(${jsArg(c.id)}, ${jsArg(c.title || '')})"><i data-lucide="x-circle"></i> حذف دائمی</button>
                </div></div>`;
}

function openTrash() {
    fetch('/superadmin/trash').then(jsonOrThrow).then(data => {
        const body = data.camps.length
            ? `<p class="manage-note">مسابقه‌های حذف‌شده ${fmtNum(data.trashDays)} روز اینجا می‌مانند و بعد خودکار پاک می‌شوند.</p>` + data.camps.map(trashRow).join('')
            : '<div class="empty-state"><span class="empty-icon"><i data-lucide="trash-2"></i></span>سطل زباله خالی است.</div>';
        Help.show('سطل زباله', body, { ok: false });
        if (typeof refreshIcons === 'function') refreshIcons();
    }).catch(e => window.showToast('دریافت سطل زباله انجام نشد: ' + e.message, 'error'));
}

function restoreCamp(id, quiet) {
    fetch(`/superadmin/camps/${encodeURIComponent(id)}/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(jsonOrThrow)
        .then(() => {
            window.showToast(quiet ? 'حذف لغو شد.' : 'مسابقه بازگردانده شد.', 'success');
            loadCamps();
            if (!quiet) openTrash();
        })
        .catch(e => window.showToast('بازگرداندن انجام نشد: ' + e.message, 'error'));
}

async function purgeCamp(id, title) {
    const typed = await uiPrompt(`حذف دائمی «${title || id}»\n\nهمه تیم‌ها، امتیازها، کاربران و تاریخچه برای همیشه پاک می‌شود و قابل بازگشت نیست (مگر از فایل پشتیبان).\n\nبرای تأیید، کلمه «حذف» را بنویسید:`);
    if (typed === null) return;
    if (!I18N.typed(typed, 'حذف')) return window.showToast('تأیید نشد؛ مسابقه حذف نشد.', 'error');
    fetch(`/superadmin/camps/${encodeURIComponent(id)}/purge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(jsonOrThrow)
        .then(() => { window.showToast('مسابقه برای همیشه حذف شد.', 'success'); loadCamps(); openTrash(); })
        .catch(e => window.showToast('حذف انجام نشد: ' + e.message, 'error'));
}

function fetchBackup(url, fallbackName) {
    window.showToast('در حال آماده‌سازی فایل پشتیبان…', 'info');
    return fetch(url).then(res => {
        if (!res.ok) return jsonOrThrow(res);
        const m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
        return res.blob().then(b => { downloadBlob(b, m ? m[1] : fallbackName); window.showToast('فایل پشتیبان دانلود شد.', 'success'); });
    }).catch(e => window.showToast('پشتیبان‌گیری انجام نشد: ' + e.message, 'error'));
}

function exportCamp(id) {
    fetchBackup(`/superadmin/camps/${encodeURIComponent(id)}/export`, `sim-camp-${id}.json`);
}

function openBackupMenu() {
    Help.show('پشتیبان‌گیری و بازیابی', `
                <p>فایل پشتیبان شامل همه مسابقه‌ها (حتی داخل سطل زباله)، امتیازها، کاربران و تصاویر است و در هر دو نسخه (Node و cPanel) قابل بازیابی است.</p>
                <div class="manage-row">
                    ${SAF.isSuper() ? `<button type="button" class="btn-primary" onclick="fetchBackup('/superadmin/backup', 'sim-camp-backup.json')"><i data-lucide="download"></i> دانلود پشتیبان کامل</button>` : ''}
                    <button type="button" onclick="document.getElementById('backupFileInput').click()"><i data-lucide="upload"></i> بازیابی از فایل پشتیبان</button>
                </div>
                <p class="manage-note">بازیابی هیچ مسابقه موجودی را بازنویسی نمی‌کند: اگر لینک یک مسابقه از قبل وجود داشته باشد، با لینک جدید ساخته می‌شود.</p>
                <p class="manage-note">برای پشتیبان‌گیری خودکار روزانه، راهنمای README (بخش «پشتیبان‌گیری») را ببینید.</p>`, { ok: false });
    if (typeof refreshIcons === 'function') refreshIcons();
}

function importBackupFile(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
        let backup;
        try { backup = JSON.parse(reader.result); } catch (e) { return window.showToast('فایل انتخاب‌شده JSON معتبر نیست.', 'error'); }
        if (!backup || backup.format !== 'sim-camp-backup') return window.showToast('این فایل، فایل پشتیبان سیم‌کمپ نیست.', 'error');
        const n = Array.isArray(backup.camps) ? backup.camps.length : 0;
        if (!await uiConfirm(`${fmtNum(n)} مسابقه از این فایل بازیابی شود؟`)) return;
        window.showToast('در حال بازیابی…', 'info');
        fetch('/superadmin/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: reader.result })
            .then(jsonOrThrow)
            .then(r => {
                const renamed = r.imported.filter(x => x.originalId && x.originalId !== x.id);
                let html = `<p>${fmtNum(r.imported.length)} مسابقه و ${fmtNum(r.media)} تصویر بازیابی شد.</p>`;
                if (renamed.length) html += '<p>این مسابقه‌ها چون لینکشان از قبل وجود داشت، با لینک جدید ساخته شدند:</p><ul>' +
                    renamed.map(x => `<li>${esc(x.title || x.originalId)}: <span dir="ltr">${esc(x.originalId)} → ${esc(x.id)}</span></li>`).join('') + '</ul>';
                if (r.foreignPasswords) html += '<p><b>توجه:</b> این فایل از نسخه دیگر برنامه (Node / cPanel) است و رمزهای عبور آن اینجا قابل استفاده نیست. از «ویرایش» هر مسابقه برای اپراتور و کاربران رمز جدید تعیین کنید.</p>';
                Help.show('بازیابی انجام شد', html);
                loadCamps();
            })
            .catch(e => window.showToast('بازیابی انجام نشد: ' + (e.status === 413 ? 'حجم فایل بیش از حد مجاز سرور است.' : e.message), 'error'));
    };
    reader.readAsText(file);
}
