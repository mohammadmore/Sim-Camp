// Camp management window: board control, finishing, passwords, change history, resets.

const AUDIT_LABELS = {
    settings: 'تغییر تنظیمات مسابقه', stage_scores: 'اصلاح دستی نمره مرحله', team_logs: 'ویرایش تاریخچه امتیاز تیم',
    judge_score_delete: 'حذف نمره داور', stage_close: 'بستن مرحله پلکانی', stage_reopen: 'بازگشایی مرحله پلکانی',
    stage_reset: 'بازنشانی مرحله', scores_reset: 'بازنشانی همه امتیازها', password_reset: 'تغییر رمز کاربر',
    password_change: 'تغییر رمز شخصی', board: 'کنترل تابلو', finish: 'پایان مسابقه',
    advanced: 'تنظیمات پیشرفته', freeze: 'مخفی کردن جدول', unfreeze: 'نمایش دوباره جدول', ceremony: 'شروع مراسم جوایز',
    appeal: 'رسیدگی به اعتراض', chance: 'کارت شانس', budget: 'تغییر بودجه', round: 'دور تصمیم‌گیری', bracket: 'جدول حذفی',
    peer: 'رأی هم‌تیمی‌ها', undo: 'برگرداندن تغییر', register_approve: 'تأیید ثبت‌نام تیم',
    links_renew: 'باطل کردن کارت‌های ورود', score_bulk: 'امتیاز گروهی به چند تیم', mark_approve: 'تأیید نمره داورها', mark_reject: 'رد نمره داورها', turns: 'برنامه نوبت‌ها',
    score_cancel: 'لغو امتیاز ثبت‌شده', judge_score_behalf: 'ثبت نمره به جای داور', admin_lock: 'قفل مسابقه (سوپرادمین)', admin_unlock: 'باز کردن قفل (سوپرادمین)',
    admin_archive: 'آرشیو مسابقه', admin_unarchive: 'خروج از آرشیو', admin_report_link: 'لینک گزارش سازمان', admin_delete: 'انتقال به سطل زباله',
    admin_restore: 'بازگرداندن از سطل زباله', admin_setup: 'ویرایش مسابقه در پنل سوپرادمین'
};

function ensureManageModal() {
    let m = document.getElementById('manageModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'manageModal';
    m.className = 'modal-overlay';
    m.style.zIndex = '10300';
    m.innerHTML = `
            <div class="modal-content glass manage-content">
                <button type="button" class="close-btn" title="بستن" onclick="document.getElementById('manageModal').style.display='none'">&times;</button>
                <h2 style="margin-top: 0;">مدیریت مسابقه</h2>
                <div class="manage-tabs" role="tablist">
                    <button type="button" role="tab" data-tab="board" class="active">تابلو و نتایج</button>
                    <button type="button" role="tab" data-tab="users">کاربران و رمزها</button>
                    <button type="button" role="tab" data-tab="audit">تاریخچه تغییرات</button>
                    <button type="button" role="tab" data-tab="reset">بازنشانی</button>
                    <button type="button" role="tab" data-tab="advanced">تنظیمات پیشرفته</button>
                </div>
                <div class="manage-pane" data-pane="board"></div>
                <div class="manage-pane" data-pane="users" hidden></div>
                <div class="manage-pane" data-pane="audit" hidden></div>
                <div class="manage-pane" data-pane="reset" hidden></div>
                <div class="manage-pane" data-pane="advanced" hidden></div>
            </div>`;
    m.querySelectorAll('.manage-tabs button').forEach(b => b.onclick = () => showManageTab(b.dataset.tab));
    document.body.appendChild(m);
    return m;
}

function showManageTab(tab) {
    const m = ensureManageModal();
    m.querySelectorAll('.manage-tabs button').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
    m.querySelectorAll('.manage-pane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    ({ board: renderManageBoard, users: renderManageUsers, audit: renderManageAudit, reset: renderManageReset,
       advanced: () => OPF.renderAdvancedTab(document.querySelector('#manageModal [data-pane="advanced"]')) })[tab]();
}

function openManageModal() {
    if (!isManager()) return showFloatingError('این بخش فقط برای اپراتور و سرداور است.');
    ensureManageModal().style.display = 'flex';
    showManageTab('board');
}

function renderManageBoard() {
    const pane = document.querySelector('#manageModal [data-pane="board"]');
    const boardUrl = appUrl('board.html?id=' + campId);
    const resultsUrl = appUrl('results.html?id=' + campId);
    const options = ['<option value="">— هیچ مرحله‌ای —</option>'].concat(currentStages.map(st =>
        `<option value="${esc(st.id)}" ${st.id === currentActiveStageId ? 'selected' : ''}>${esc(st.name)}</option>`)).join('');
    const announcing = currentAnnouncement && currentAnnouncement.active;
    pane.innerHTML = `
            <section class="manage-section">
                <h3>مرحله در حال اجرا</h3>
                <p class="manage-note">روی تابلوی زنده بالای جدول نمایش داده می‌شود.</p>
                <div class="manage-row">
                    <select id="activeStageSelect" aria-label="مرحله در حال اجرا">${options}</select>
                    <button type="button" class="manage-primary" onclick="saveActiveStage()">نمایش روی تابلو</button>
                </div>
            </section>
            <section class="manage-section">
                <h3>اعلام نتایج</h3>
                <p class="manage-note">شمارش معکوس و سکوی قهرمانی روی همه تابلوها نمایش داده می‌شود.</p>
                <div class="manage-row">
                    ${announcing
                    ? `<button type="button" onclick="setAnnouncement('hide')">بازگشت تابلو به جدول</button>`
                    : `<button type="button" class="manage-primary" onclick="setAnnouncement('show')"><i data-lucide="trophy"></i> نمایش نتایج روی تابلو</button>`}
                    ${isLocked ? '<span class="manage-badge">مسابقه قفل است</span>' : `<button type="button" class="manage-danger" onclick="finishCompetition()"><i data-lucide="flag"></i> پایان مسابقه و اعلام نتایج</button>`}
                </div>
            </section>
            <section class="manage-section">
                <h3>لینک‌ها و چاپ</h3>
                <div class="manage-links">
                    <div class="manage-qr">${qrSvg(boardUrl, 4)}<span>تابلوی زنده</span></div>
                    <div class="manage-row" style="flex-direction: column; align-items: stretch;">
                        <button type="button" onclick="copyText(${jsArg(boardUrl)})">کپی لینک تابلو</button>
                        <button type="button" onclick="copyText(${jsArg(appUrl('operator.html?id=' + campId))})">کپی لینک ورود داوران</button>
                        <a class="manage-link-btn" href="${esc(resultsUrl)}" target="_blank" rel="opener"><i data-lucide="printer"></i> چاپ / PDF نتایج و تقدیرنامه‌ها</a>
                    </div>
                </div>
            </section>`;
}

function saveActiveStage() {
    const v = document.getElementById('activeStageSelect').value || null;
    apiPost(`/api/board?id=${campId}`, { activeStageId: v }).then(() => {
        currentActiveStageId = v;
        showToast(v ? 'مرحله جاری روی تابلو نمایش داده می‌شود.' : 'نمایش مرحله جاری حذف شد.', 'success');
    }).catch(e => showToast(e.message, 'error'));
}

function setAnnouncement(mode) {
    apiPost(`/api/board?id=${campId}`, { announcement: mode }).then(() => {
        currentAnnouncement = mode === 'show' ? { active: true, at: Date.now() } : null;
        showToast(mode === 'show' ? 'نتایج روی تابلو اعلام شد.' : 'تابلو به جدول بازگشت.', 'success');
        renderManageBoard();
    }).catch(e => showToast(e.message, 'error'));
}

async function finishCompetition() {
    if (!await uiConfirm('مسابقه پایان یابد؟\n\n• ثبت و تغییر امتیاز برای همه قفل می‌شود\n• نتایج نهایی روی تابلو اعلام می‌شود\n• اگر اشتباه شد، از «تاریخچه تغییرات» یا پنل سوپرادمین باز می‌شود')) return;
    apiPost(`/api/finish?id=${campId}`, { announce: true }).then(() => {
        isLocked = true;
        currentAnnouncement = { active: true, at: Date.now() };
        showToast('مسابقه به پایان رسید و نتایج اعلام شد.', 'success');
        renderManageBoard();
    }).catch(e => showToast(e.message, 'error'));
}

function renderManageUsers() {
    const pane = document.querySelector('#manageModal [data-pane="users"]');
    pane.innerHTML = '<p class="manage-note">در حال بارگذاری…</p>';
    fetch(`/api/users?id=${campId}`).then(jsonOrThrow).then(data => {
        const rows = data.users.map(u => `
                <div class="manage-user">
                    <div><b>${esc(displayUserName(u))}</b> <span class="manage-badge">${ROLE_LABELS[u.role] || u.role}</span><div class="manage-note" dir="ltr" style="text-align: right;">${esc(u.username)}</div></div>
                    ${u.canReset ? `<button type="button" onclick="resetUserPassword(${jsArg(u.username)}, ${jsArg(displayUserName(u))})">تغییر رمز</button>` : '<span class="manage-note">—</span>'}
                </div>`).join('');
        pane.innerHTML = `
                <section class="manage-section"><h3>کارت‌های ورود</h3><p class="manage-note">هر داور با اسکن کارت خودش، بدون نام کاربری و رمز وارد می‌شود. کارت‌ها را چاپ کنید یا لینک هر نفر را بفرستید.</p><button type="button" class="manage-primary" onclick="OPF.tool('cards')"><i data-lucide="qr-code"></i> دیدن و چاپ کارت‌ها</button></section>
                <p class="manage-note">${currentUser.role === 'operator' ? 'اپراتور می‌تواند رمز سرداوران و داوران را تغییر دهد.' : 'سرداور می‌تواند رمز داوران را تغییر دهد.'} برای افزودن یا حذف کاربر به سوپرادمین مراجعه کنید.</p>
                ${rows || '<p class="manage-note">کاربری تعریف نشده است.</p>'}
                <section class="manage-section"><h3>رمز عبور خودم</h3><button type="button" onclick="changeMyPassword()">تغییر رمز عبور من</button></section>`;
    }).catch(e => { pane.innerHTML = `<p class="manage-note">${esc(e.message)}</p>`; });
}

async function resetUserPassword(username, name) {
    const pw = await uiNewPassword(`رمز عبور جدید برای «${name}»`);
    if (!pw) return;
    apiPost(`/api/users/reset_password?id=${campId}`, { username, newPassword: pw })
        .then(() => showToast(`رمز «${name}» تغییر کرد. نشست‌های فعلی او بسته شد.`, 'success'))
        .catch(e => showToast(e.message, 'error'));
}

async function changeMyPassword() {
    const current = await uiPrompt('رمز عبور فعلی شما:', '', { password: 'current' });
    if (current === null) return;
    const pw = await uiNewPassword('رمز عبور جدید شما');
    if (!pw) return;
    apiPost('/api/user/password', { campId, currentPassword: current, newPassword: pw }).then(res => {
        if (res.token) Auth.set(res.token);
        showToast('رمز عبور شما تغییر کرد.', 'success');
    }).catch(e => showToast(e.message, 'error'));
}

function auditText(e) {
    const d = e.details || {};
    const parts = [];
    if (d.stage) parts.push('مرحله «' + d.stage + '»');
    if (d.team) parts.push('تیم «' + d.team + '»');
    if (d.judge) parts.push('داور: ' + d.judge);
    if (Array.isArray(d.teams) && d.teams.length) parts.push('تیم‌ها: ' + d.teams.join('، '));
    if (Array.isArray(d.changed) && d.changed.length) parts.push(d.changed.map(c => `${c.team}: ${c.value}`).join('، '));
    if (d.scoreBefore !== undefined) parts.push(`امتیاز ${fmtNum(d.scoreBefore, currentNumLang)} ← ${fmtNum(d.scoreAfter, currentNumLang)}`);
    if (d.target) parts.push('کاربر: ' + d.target);
    if (Array.isArray(d.addedTeams) && d.addedTeams.length) parts.push('تیم جدید: ' + d.addedTeams.join('، '));
    if (Array.isArray(d.removedTeams) && d.removedTeams.length) parts.push('تیم حذف‌شده: ' + d.removedTeams.join('، '));
    if (d.activeStage !== undefined) parts.push(d.activeStage ? 'مرحله جاری: ' + d.activeStage : 'حذف مرحله جاری');
    if (d.announcement) parts.push(d.announcement === 'show' ? 'نمایش نتایج' : 'پنهان کردن نتایج');
    if (d.value !== undefined) parts.push('امتیاز ' + fmtNum(d.value, currentNumLang));
    if (d.count !== undefined) parts.push(fmtNum(d.count, currentNumLang) + ' مورد');
    if (d.multiplier) parts.push('ضریب ' + fmtNum(d.multiplier, currentNumLang));
    if (d.card) parts.push('کارت «' + d.card + '»');
    if (d.round) parts.push('دور «' + d.round + '»');
    if (d.amount !== undefined) parts.push('مبلغ ' + fmtNum(d.amount, currentNumLang));
    if (d.status) parts.push({ accepted: 'پذیرفته شد', rejected: 'رد شد', open: 'باز' }[d.status] || d.status);
    if (d.of) parts.push('«' + (AUDIT_LABELS[d.of] || d.of) + '»');
    return parts.join('؛ ');
}

function renderManageAudit() {
    const pane = document.querySelector('#manageModal [data-pane="audit"]');
    pane.innerHTML = '<p class="manage-note">در حال بارگذاری…</p>';
    fetch(`/api/audit?id=${campId}`).then(jsonOrThrow).then(data => {
        if (!data.entries.length) { pane.innerHTML = '<p class="manage-note">هنوز تغییری ثبت نشده است. (امتیازهای لحظه‌ای در «تاریخچه امتیازات» هر تیم دیده می‌شوند.)</p>'; return; }
        pane.innerHTML = `<div class="audit-list">${data.entries.map(e => `
                <div class="audit-item">
                    <div class="audit-head"><b>${esc(AUDIT_LABELS[e.action] || e.action)}</b><span class="manage-note">${esc(new Date(e.ts).toLocaleString(I18N.locale))}</span></div>
                    <div class="manage-note">توسط ${esc(e.by.name)} (${ROLE_LABELS[e.by.role] || ''})</div>
                    ${auditText(e) ? `<div class="audit-details">${esc(auditText(e))}</div>` : ''}
                    ${e.undone ? '<div class="manage-note">↶ برگردانده شد</div>' : (e.canUndo ? `<button type="button" class="audit-undo" onclick="OPF.undo(${jsArg(e.id)}, ${jsArg(AUDIT_LABELS[e.action] || e.action)})">↶ برگرداندن این تغییر</button>` : '')}
                </div>`).join('')}</div>`;
    }).catch(e => { pane.innerHTML = `<p class="manage-note">${esc(e.message)}</p>`; });
}

function renderManageReset() {
    const pane = document.querySelector('#manageModal [data-pane="reset"]');
    const opts = currentStages.map(st => `<option value="${esc(st.id)}">${esc(st.name)}</option>`).join('');
    pane.innerHTML = `
            <section class="manage-section">
                <h3>بازنشانی یک مرحله</h3>
                <p class="manage-note">همه نمرات داوران و امتیاز این مرحله پاک و مرحله (در صورت بسته بودن) باز می‌شود. امتیازهای لحظه‌ای حفظ می‌شوند.</p>
                <div class="manage-row"><select id="resetStageSelect" aria-label="مرحله">${opts}</select><button type="button" class="manage-danger" onclick="resetStage()">بازنشانی مرحله</button></div>
            </section>
            ${currentUser.role === 'operator' ? `
            <section class="manage-section">
                <h3>شروع دوباره کل مسابقه</h3>
                <p class="manage-note">همه امتیازها، نمرات داوران و مراحل بسته‌شده پاک می‌شوند. تیم‌ها، مراحل و کاربران باقی می‌مانند. تا وقتی چیز تازه‌ای ثبت نشده، از «تاریخچه تغییرات» قابل برگرداندن است.</p>
                <button type="button" class="manage-danger" onclick="resetAllScores()">بازنشانی همه امتیازها</button>
            </section>` : ''}`;
}

async function resetStage() {
    const sel = document.getElementById('resetStageSelect');
    if (!sel.value) return;
    const name = sel.options[sel.selectedIndex].text;
    if (!await uiConfirm(`همه نمرات مرحله «${name}» پاک شود؟ تا وقتی چیز تازه‌ای ثبت نشده، از «تاریخچه تغییرات» قابل برگرداندن است.`)) return;
    apiPost(`/api/stage/reset?id=${campId}`, { stageId: sel.value }).then(res => {
        if (res.teams) { currentTeams = res.teams; ensureLogsFormat(currentTeams); renderPreviewBoard(); renderStagesButtons(); }
        showToast(`مرحله «${name}» بازنشانی شد.`, 'success');
    }).catch(e => showToast(e.message, 'error'));
}

async function resetAllScores() {
    const word = await uiPrompt('برای پاک کردن همه امتیازها، کلمه «بازنشانی» را تایپ کنید:');
    if (word === null) return;
    if (!I18N.typed(word, 'بازنشانی')) return showToast('عبارت تأیید درست وارد نشد؛ کاری انجام نشد.', 'error');
    apiPost(`/api/scores/reset?id=${campId}`, { confirm: 'RESET' }).then(res => {
        if (res.teams) { currentTeams = res.teams; ensureLogsFormat(currentTeams); }
        currentClosedStages = {}; currentStageTieredResults = {};
        renderPreviewBoard(); renderStagesButtons();
        showToast('همه امتیازها پاک شد.', 'success');
    }).catch(e => showToast(e.message, 'error'));
}
