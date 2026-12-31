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
                ${SAF.isSuper() ? '<h3>پشتیبان‌های روی سرور</h3><div id="serverBackups"><p class="manage-note">در حال بارگذاری…</p></div>' : ''}`, { ok: false });
    if (typeof refreshIcons === 'function') refreshIcons();
    if (SAF.isSuper()) fetch('/superadmin/backups').then(jsonOrThrow).then(showServerBackups).catch(e => { document.getElementById('serverBackups').innerHTML = `<p class="manage-note">${esc(e.message)}</p>`; });
}

const backupPost = body => fetch('/superadmin/backups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(jsonOrThrow);

// The files the app writes by itself every night.
function showServerBackups(d) {
    const box = document.getElementById('serverBackups');
    if (!box) return;
    const size = n => (n > 1048576 ? `${fmtNum(Math.round(n / 104857.6) / 10)} مگابایت` : `${fmtNum(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);
    box.innerHTML = `<p class="manage-note">${d.auto === false ? 'پشتیبان خودکار خاموش است (متغیر AUTO_BACKUP).' : 'برنامه هر شب خودش یک پشتیبان می‌سازد و چند تای آخر را نگه می‌دارد. گاهی یکی را دانلود کنید و جای دیگری هم نگه دارید.'}</p>
        <div class="manage-row"><button type="button" id="bkNow"><i data-lucide="hard-drive-download"></i> ساختن پشتیبان همین حالا</button></div>
        ${d.files.map((f, i) => `<div class="card-row"><div><b>${esc(new Date(f.at).toLocaleString(I18N.locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</b><small>${size(f.size)}</small></div>
            <button type="button" data-down="${i}">دانلود</button><button type="button" data-open="${i}">بازیابی…</button></div><div data-camps="${i}" hidden></div>`).join('') || '<p class="manage-note">هنوز پشتیبانی روی سرور نیست.</p>'}`;
    box.querySelector('#bkNow').onclick = e => {
        e.currentTarget.disabled = true;
        backupPost({ op: 'now' }).then(r => { showServerBackups({ ...d, files: r.files }); showToast(`پشتیبان ${fmtNum(r.camps)} مسابقه ساخته شد.`, 'success'); }).catch(err => { showToast(err.message, 'error'); const b = document.getElementById('bkNow'); if (b) b.disabled = false; });
    };
    box.querySelectorAll('[data-down]').forEach(b => b.onclick = () => { const f = d.files[b.dataset.down]; fetchBackup('/superadmin/backups/' + encodeURIComponent(f.name), f.name); });
    box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
        const list = box.querySelector(`[data-camps="${b.dataset.open}"]`), name = d.files[b.dataset.open].name;
        list.hidden = !list.hidden;
        if (list.hidden) return;
        list.innerHTML = '<p class="manage-note">در حال بارگذاری…</p>';
        backupPost({ op: 'list', name }).then(r => {
            list.innerHTML = `<div class="manage-section"><p class="manage-note">کدام مسابقه‌ها برگردند؟ مسابقه‌های موجود دست نمی‌خورند؛ اگر لینک تکراری باشد، نسخه برگشته لینک تازه می‌گیرد.</p>
                ${r.camps.map(c => `<label class="card-row"><input type="checkbox" value="${esc(c.id)}"><div><b>${esc(c.title || c.id)}</b><small>${esc(c.orgName)}، ${fmtNum(c.teams)} تیم${c.deleted ? '، در سطل زباله' : ''}</small></div></label>`).join('') || '<p class="manage-note">این فایل مسابقه‌ای ندارد.</p>'}
                ${r.camps.length ? '<button type="button" class="btn-primary" data-restore>بازیابی انتخاب‌شده‌ها</button>' : ''}</div>`;
            const go = list.querySelector('[data-restore]');
            if (go) go.onclick = () => {
                const ids = [...list.querySelectorAll('input:checked')].map(i => i.value);
                if (!ids.length) return showToast('دست‌کم یک مسابقه را انتخاب کنید.', 'error');
                go.disabled = true;
                backupPost({ op: 'restore', name, ids }).then(showImported).catch(e => { go.disabled = false; showToast(e.message, 'error'); });
            };
        }).catch(e => { list.innerHTML = `<p class="manage-note">${esc(e.message)}</p>`; });
    });
    refreshIcons();
}

function showImported(r) {
    const renamed = r.imported.filter(x => x.originalId && x.originalId !== x.id);
    let html = `<p>${fmtNum(r.imported.length)} مسابقه و ${fmtNum(r.media)} تصویر بازیابی شد.</p>`;
    if (renamed.length) html += '<p>این مسابقه‌ها چون لینکشان از قبل وجود داشت، با لینک جدید ساخته شدند:</p><ul>' +
        renamed.map(x => `<li>${esc(x.title || x.originalId)}: <span dir="ltr">${esc(x.originalId)} → ${esc(x.id)}</span></li>`).join('') + '</ul>';
    if (r.foreignPasswords) html += '<p><b>توجه:</b> این فایل از نسخه دیگر برنامه (Node / cPanel) است و رمزهای عبور آن اینجا قابل استفاده نیست. از «ویرایش» هر مسابقه برای اپراتور و کاربران رمز جدید تعیین کنید.</p>';
    Help.show('بازیابی انجام شد', html);
    loadCamps();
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
                showImported(r);
            })
            .catch(e => window.showToast('بازیابی انجام نشد: ' + (e.status === 413 ? 'حجم فایل بیش از حد مجاز سرور است.' : e.message), 'error'));
    };
    reader.readAsText(file);
}
