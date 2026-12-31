// Dashboard: the list of camps and the actions on each card.

function campMatchesFilter(camp) {
    const f = document.getElementById('campFilter').value;
    const locked = !!camp.locked;
    if (f === 'archived') return !!camp.archived;
    if (f === 'all') return true;
    if (camp.archived) return false;
    if (f === 'open') return !locked;
    if (f === 'locked') return locked;
    return true;
}

function toggleArchive(id, status, btnElement) {
    const card = btnElement.closest('.camp-card');
    const willHide = card && !campMatchesFilter({ ...allFetchedCamps.find(c => c.id === id), archived: status });
    if (card && willHide) {
        // Fly the card into the filter box so it is clear where it went.
        const targetBtn = document.getElementById('campFilter');
        const cardRect = card.getBoundingClientRect();
        const targetRect = targetBtn.getBoundingClientRect();
        const deltaX = (targetRect.left + targetRect.width / 2) - (cardRect.left + cardRect.width / 2);
        const deltaY = (targetRect.top + targetRect.height / 2) - (cardRect.top + cardRect.height / 2);
        card.style.position = 'relative';
        card.style.zIndex = '2500';
        card.style.pointerEvents = 'none';
        card.style.transition = 'transform 0.6s cubic-bezier(0.5, 0, 0.2, 1), opacity 0.5s ease-out';
        card.style.transform = `translate(${deltaX}px, ${deltaY}px) scale(0.05)`;
        card.style.opacity = '0';
    } else if (card) {
        btnElement.style.opacity = '0.5';
        btnElement.innerText = 'درحال ثبت...';
    }
    setTimeout(() => {
        fetch(`/superadmin/camps/${id}/archive`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ archived: status })
        })
        .then(jsonOrThrow)
        .then(() => {
            loadCamps();
            window.showToast(status ? 'مسابقه آرشیو شد (از فیلتر «آرشیو» قابل مشاهده است).' : 'مسابقه از آرشیو خارج شد.', 'success');
        })
        .catch(e => { window.showToast(e.message, 'error'); loadCamps(); });
    }, willHide ? 600 : 0);
}

function loadCamps() {
    fetch('/superadmin/camps')
    .then(jsonOrThrow)
    .then(data => {
        allFetchedCamps = data.camps;
        (data.camps || []).forEach(c => I18N.names(c));
        const badge = document.getElementById('trashCountBadge');
        if (badge) { badge.textContent = fmtNum(data.trashCount || 0); badge.style.display = data.trashCount ? '' : 'none'; }
        renderCampsGrid();
    })
    .catch(e => { if (e.status !== 401) window.showToast('دریافت فهرست مسابقات انجام نشد: ' + e.message, 'error'); });
}

function renderCampsGrid() {
    const grid = document.getElementById('campsGrid');
    grid.innerHTML = '';
    const q = toEnDigits(document.getElementById('campSearch').value).trim().toLowerCase();
    const campsToShow = allFetchedCamps.filter(campMatchesFilter).filter(c => !q ||
        [c.title, c.orgName, c.id].some(v => String(v || '').toLowerCase().includes(q)));
    const archivedCount = allFetchedCamps.filter(c => c.archived).length;
    document.getElementById('campsSummary').textContent =
        `${fmtNum(campsToShow.length)} مورد از ${fmtNum(allFetchedCamps.length)} مسابقه` + (archivedCount ? `، ${fmtNum(archivedCount)} مسابقه در آرشیو` : '');

    if (campsToShow.length === 0) {
        grid.innerHTML = allFetchedCamps.length === 0
            ? '<div class="empty-state"><span class="empty-icon"><i data-lucide="tent"></i></span>هنوز مسابقه‌ای ساخته نشده است.<br><small>با «مسابقه جدید» یا «ورود اکسل» شروع کنید.</small></div>'
            : '<div class="empty-state"><span class="empty-icon"><i data-lucide="search-x"></i></span>مسابقه‌ای با این جستجو یا فیلتر پیدا نشد.</div>';
        return;
    }

    campsToShow.forEach((camp, index) => {
        const card = document.createElement('div');
        card.className = 'camp-card fade-in-up';
        card.style.animationDelay = `${index * 0.05}s`;
        if (camp.archived) card.style.opacity = '0.75';
        
        const isLocked = !!camp.locked;
        const statusBadge = camp.archived
            ? '<span class="camp-badge badge-archived"><i data-lucide="archive"></i> آرشیو</span>'
            : isLocked
                ? '<span class="camp-badge badge-locked"><i data-lucide="lock"></i> قفل شده</span>'
                : '<span class="camp-badge badge-active"><i data-lucide="circle-check"></i> فعال</span>';
        const item = (icon, label, call, title, cls) => `<button type="button" role="menuitem" onclick="${call}"${cls ? ` class="${cls}"` : ''} title="${title}"><i data-lucide="${icon}"></i> ${label}</button>`;
        const stat = (icon, text) => `<span><i data-lucide="${icon}"></i> ${text}</span>`;

        // What the camp is, the two things done most often, and everything else in the «⋯» menu.
        card.innerHTML = `
                    <div class="camp-card-head">
                        <div class="camp-card-title">
                            <h3>${esc(camp.title || 'بدون عنوان')}</h3>
                            <div class="camp-card-org"><i data-lucide="building-2"></i> ${esc(camp.orgName || '-')}</div>
                            ${SAF.ownerLabel(camp)}
                        </div>
                        <div class="menu-wrap">
                            <button type="button" class="camp-menu-btn" onclick="toggleCampMenu(this)" aria-haspopup="menu" aria-expanded="false" aria-label="کارهای بیشتر" title="کارهای بیشتر"><i data-lucide="ellipsis"></i></button>
                            <div class="menu-pop" role="menu">
                                ${item(isLocked ? 'lock-open' : 'lock', isLocked ? 'باز کردن قفل' : 'قفل کردن', `toggleLock('${camp.id}', ${!isLocked})`, isLocked ? 'باز کردن قفل و امکان ثبت امتیاز' : 'قفل کردن ثبت امتیاز')}
                                ${item('clipboard-check', 'بررسی آمادگی', `openCampReady('${camp.id}')`, 'چه چیزی پیش از شروع مسابقه کم است؟')}
                                ${item('contact', 'کارت‌های ورود', `openCampCards('${camp.id}')`, 'کارت QR هر داور و تیم برای چاپ یا فرستادن')}
                                ${item('copy', 'تکثیر', `duplicateCamp('${camp.id}')`, 'ساخت دوره جدید با همین تیم‌ها، مراحل و کاربران')}
                                ${SAF.cardExtras(camp)}
                                ${item('download', 'خروجی', `exportCamp('${camp.id}')`, 'دانلود فایل پشتیبان همین مسابقه (با امتیازها و تصاویر)')}
                                ${camp.archived ? item('archive-restore', 'خروج از آرشیو', `toggleArchive('${camp.id}', false, this)`, 'خروج از آرشیو') : item('archive', 'آرشیو', `toggleArchive('${camp.id}', true, this)`, 'آرشیو این رویداد')}
                                ${item('trash-2', 'حذف', `deleteCamp('${camp.id}')`, 'انتقال به سطل زباله', 'menu-danger camp-delete-btn')}
                            </div>
                        </div>
                    </div>
                    <div class="camp-stats">
                        ${statusBadge}
                        ${stat('users', `${fmtNum(camp.teamCount || 0)} تیم`)}
                        ${stat('layers', `${fmtNum(camp.stageCount || 0)} مرحله`)}
                        ${camp.createdAt ? stat('calendar', esc(new Date(camp.createdAt).toLocaleDateString(I18N.locale, { year: 'numeric', month: 'short', day: 'numeric' }))) : ''}
                    </div>
                    <div class="camp-actions">
                        <a href="operator.html?id=${camp.id}" target="_blank" class="camp-main"><i data-lucide="external-link"></i> پنل اپراتور</a>
                        <a href="board.html?id=${camp.id}" target="_blank"><i data-lucide="monitor"></i> تابلوی زنده</a>
                    </div>
                    <div class="camp-links">
                        <button type="button" onclick="openSetupMode('${camp.id}')" title="ویرایش تنظیمات"><i data-lucide="pencil"></i> ویرایش</button>
                        <button type="button" onclick="openCampLinks('${camp.id}')" title="لینک‌ها و QR"><i data-lucide="qr-code"></i> لینک‌ها و QR</button>
                        ${SAF.cardAnalysis(camp)}
                    </div>
                `;
        grid.appendChild(card);
    });
    if(typeof refreshIcons === 'function') refreshIcons();
}

// The «⋯» menu of a card: one open at a time; a click elsewhere or Escape closes it.
function closeCampMenus(except) {
    document.querySelectorAll('.menu-wrap.open').forEach(w => {
        if (w === except) return;
        w.classList.remove('open');
        w.querySelector('.camp-menu-btn').setAttribute('aria-expanded', 'false');
        w.closest('.camp-card').classList.remove('menu-open');
    });
}

function toggleCampMenu(btn) {
    const wrap = btn.parentElement;
    closeCampMenus(wrap);
    const open = wrap.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
    wrap.closest('.camp-card').classList.toggle('menu-open', open);
    if (open) wrap.querySelector('.menu-pop button').focus();
}

document.addEventListener('click', e => closeCampMenus(e.target.closest('.menu-pop') ? null : e.target.closest('.menu-wrap')));
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('.menu-wrap.open');
    if (open) { closeCampMenus(); open.querySelector('.camp-menu-btn').focus(); }
});

function campById(id) { return allFetchedCamps.find(c => c.id === id) || {}; }

async function duplicateCamp(id) {
    const src = campById(id);
    const title = await uiPrompt('عنوان مسابقه جدید (تیم‌ها، مراحل و کاربران کپی می‌شوند؛ امتیازها خیر):', `${src.title || ''} (دوره جدید)`);
    if (title === null) return;
    const rawId = await uiPrompt('لینک اختصاصی مسابقه جدید (اختیاری؛ حروف انگلیسی، عدد، - و _). خالی بگذارید تا لینک تصادفی ساخته شود:', '');
    if (rawId === null) return;
    const customId = normalizeCustomId(rawId);
    if (customId && !CAMP_ID_RE.test(customId)) return window.showToast(CAMP_ID_HELP, 'error');
    fetch(`/superadmin/camps/${id}/duplicate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, customId: customId || undefined }) })
        .then(jsonOrThrow)
        .then(() => { window.showToast('مسابقه جدید ساخته شد.', 'success'); loadCamps(); })
        .catch(e => window.showToast('تکثیر انجام نشد: ' + e.message, 'error'));
}

// Deleting moves the camp to the trash (restorable for 30 days); the live board and logins stop at once.
async function deleteCamp(id) {
    const camp = campById(id);
    const name = camp.title || 'بدون عنوان';
    if (!await uiConfirm(`«${name}» به سطل زباله منتقل شود؟\n\nلینک‌های ورود و تابلوی زنده از کار می‌افتند. تا ۳۰ روز می‌توانید آن را از «سطل زباله» بازگردانید؛ بعد از آن برای همیشه پاک می‌شود.`)) return;
    fetch(`/superadmin/camps/${id}/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(jsonOrThrow)
        .then(() => {
            loadCamps();
            window.undoToast(`«${name}» به سطل زباله رفت.`, () => restoreCamp(id, true), 8);
        })
        .catch(e => window.showToast('حذف انجام نشد: ' + e.message, 'error'));
}

function toggleLock(id, lockStatus) {
    fetch(`/superadmin/camps/${id}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locked: lockStatus })
    })
    .then(jsonOrThrow)
    .then(() => { window.showToast(lockStatus ? 'مسابقه قفل شد.' : 'قفل مسابقه باز شد.', 'success'); loadCamps(); })
    .catch(e => window.showToast('تغییر قفل انجام نشد: ' + e.message, 'error'));
}

// Personal sign-in cards of a camp (operators included).
function openCampCards(id) {
    fetch(`/superadmin/camps/${encodeURIComponent(id)}/links`).then(jsonOrThrow).then(d => Cards.open(d, {
        campId: id, renew: () => fetch(`/superadmin/camps/${encodeURIComponent(id)}/links/renew`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(jsonOrThrow).then(() => openCampCards(id))
    })).catch(e => showToast(e.message, 'error'));
}

function openCampReady(id) {
    fetch(`/superadmin/camps/${encodeURIComponent(id)}/ready`).then(jsonOrThrow).then(d => {
        const op = 'پنل اپراتور';
        Help.show(`آمادگی «${campById(id).title || ''}»`, Cards.checksHtml(d.checks, { settings: 'ویرایش', board: 'باز کردن تابلو', advanced: 'ویرایش', judges: op, registrations: op, review: op, appeals: op, reset: op }), { ok: 'بستن' });
        document.querySelectorAll('#helpModal [data-go]').forEach(b => b.onclick = () => {
            const go = b.dataset.go;
            if (go === 'settings' || go === 'advanced') { document.getElementById('helpModal').style.display = 'none'; openSetupMode(id); }
            else window.open(`${go === 'board' ? 'board' : 'operator'}.html?id=${encodeURIComponent(id)}`, '_blank', 'noopener');
        });
        refreshIcons();
    }).catch(e => showToast(e.message, 'error'));
}

function openCampLinks(id) {
    const camp = campById(id);
    const op = appUrl('operator.html?id=' + id);
    const board = appUrl('board.html?id=' + id);
    const results = appUrl('results.html?id=' + id);
    // Same shape as SAF.linksExtra: text, address and buttons first, QR at the end side.
    const block = (title, url, note) => `
                <div class="link-block">
                    <div class="link-info">
                        <b>${title}</b><span class="manage-note">${note}</span>
                        <input type="text" readonly value="${esc(url)}" dir="ltr" onclick="this.select()" aria-label="${title}">
                        <div class="manage-row">
                            <button type="button" onclick="copyText(${jsArg(url)})">کپی لینک</button>
                            <a class="manage-link-btn" href="${esc(url)}" target="_blank" rel="noopener">باز کردن</a>
                        </div>
                    </div>
                    <div class="link-qr">${qrSvg(url, 4)}</div>
                </div>`;
    Help.show(`لینک‌های «${camp.title || ''}»`,
        `<div class="manage-row"><button type="button" class="btn-primary" onclick="openCampCards('${esc(id)}')"><i data-lucide="contact"></i> کارت ورود شخصی برای هر داور</button></div>` +
        block('ورود اپراتور و داوران', op, 'این لینک را به اپراتور و داورها بدهید؛ با نام کاربری و رمز خود وارد می‌شوند.') +
        block('تابلوی زنده', board, 'برای نمایش روی تلویزیون یا پروژکتور؛ نیاز به ورود ندارد.') +
        block('نتایج و تقدیرنامه (چاپ)', results, 'جدول نتایج و تقدیرنامه‌ها برای چاپ یا ذخیره PDF.') + SAF.linksExtra(id), { ok: false });
}
