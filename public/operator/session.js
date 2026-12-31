// Signing in and out, and the header that shows who is signed in.

let sessionEnded = false;

window.onAuthExpired = function () {
    if (sessionEnded) return;
    sessionEnded = true;
    Auth.clear();
    uiAlert('نشست شما منقضی شده یا دسترسی شما تغییر کرده است. لطفاً دوباره وارد شوید.\nاگر امتیازی در صف ارسال باشد، بعد از ورود خودکار فرستاده می‌شود.').then(() => window.location.reload());
};

let loginBusy = false;

function showLoginError(text) {
    const err = document.getElementById('errorMsg');
    err.innerText = text;
    err.style.display = 'block';
}

function setLoginBusy(on, restore) {
    loginBusy = on;
    const btn = document.getElementById('loginBtn');
    btn.disabled = on;
    btn.textContent = on ? 'در حال ورود…' : 'ورود';
    document.getElementById('loginForm').classList.toggle('restoring', on && !!restore);
}

function login(opts) {
    const restore = !!(opts && opts.restore);
    const username = document.getElementById('opUsername').value.trim();
    const password = document.getElementById('opPassword').value;
    const err = document.getElementById('errorMsg');
    
    if (loginBusy) return;
    if (!restore && !(opts && opts.link) && !(username && password)) {
        showLoginError(username ? 'رمز عبور را وارد کنید.' : 'نام کاربری را وارد کنید.');
        document.getElementById(username ? 'opPassword' : 'opUsername').focus();
        return;
    }
    err.style.display = 'none';
    setLoginBusy(true, restore);
    
    fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts && opts.link ? { id: campId, link: opts.link } : restore ? { id: campId, token: Auth.get() } : { id: campId, password: password, username: username })
    })
    .then(res => res.json())
    .then(data => {
        setLoginBusy(false);
        if (data.success) {
            try {
                if (data.token) Auth.set(data.token, restore ? undefined : (opts && opts.link) || document.getElementById('opKeep').checked ? true : false);
                if (!window._connMounted) {
                    window._connMounted = true;
                    ConnectionStatus.mount();
                    ConnectionStatus.ok();
                    OfflineQueue.init('offline_queue_' + campId + '_' + (data.user && data.user.username));
                }
                const pEl = document.getElementById('opPassword');
                if (pEl) pEl.value = '';
                currentUser = data.user;
                currentTeams = data.teams || [];
                ensureLogsFormat(currentTeams);
                currentStages = data.stages || [];
                currentOrgName = data.orgName || "";
                currentTitle = data.title || "";
                currentNumLang = data.numLang || "fa";
                currentDir = data.dir || "rtl";
                currentLogo = data.logo || "";
                isLocked = !!data.locked;
                currentFieldJudgingMode = data.fieldJudgingMode || 'free';
                currentFieldJudgingValues = data.fieldJudgingValues || [5, 10, 15, 20];
                currentPositiveTags = data.positiveTags || ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
                currentNegativeTags = data.negativeTags || ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
                currentCampType = data.campType || 'simple';
                currentTieredPointsLadder = (data.tieredPointsLadder && Array.isArray(data.tieredPointsLadder)) ? data.tieredPointsLadder : [500, 400, 300, 200, 100];
                currentTimeScoring = data.timeScoring || 'seconds';
                currentClosedStages = data.closedStages || {};
                currentStageTieredResults = data.stageTieredResults || {};
                currentActiveStageId = data.activeStageId || null;
                currentAnnouncement = data.announcement || null;
                if (window.OPF) OPF.onData(data);
                
                const topOrg = document.getElementById('topOrgLogo');
                if (topOrg) {
                    if (currentLogo) { topOrg.src = currentLogo; topOrg.style.display = 'block'; }
                    else { topOrg.style.display = 'none'; }
                }

                updateHeaderUI();
                currentTeams.forEach(t => { 
                    signs[t.id] = '+'; 
                });

                document.getElementById('loginSection').style.display = 'none';
                RefDesk.start();

                if (currentUser && currentUser.role === 'referee') {
                    document.getElementById('operatorSection').style.display = 'none';
                    openFieldJudging();
                    Help.once('referee', 'راهنمای داوری', REFEREE_HELP);
                } else {
                    document.getElementById('operatorSection').style.display = 'block';
                    document.body.classList.add('op-on');
                    dockCornerControls();
                    renderDashboard();
                    Help.once('operator', 'راهنمای پنل اپراتور', OPERATOR_HELP);
                }
            } catch (e) {
                console.error("Login initialization error:", e);
                if (err) { err.innerText = "خطا در بارگذاری پنل: " + (e.message || e); err.style.display = 'block'; }
                document.getElementById('loginSection').style.display = 'block';
            }
        } else {
            // The server is starting or busy: the session may still be good.
            if (restore && data.error) return retryRestore();
            if (restore) Auth.clear();
            if (opts && opts.link && !data.error) data.message = 'این کارت ورود دیگر معتبر نیست (شاید رمز شما تغییر کرده است). با نام کاربری و رمز وارد شوید یا کارت تازه بگیرید.';
            if (err) {
                err.innerText = data.message || "نام کاربری یا رمز عبور اشتباه است یا مسابقه یافت نشد!";
                err.style.display = 'block';
            }
        }
    })
    .catch(errFetch => {
        setLoginBusy(false);
        if (restore) return retryRestore();
        console.error("Login fetch error:", errFetch);
        showLoginError('خطا در برقراری ارتباط با سرور. اینترنت را بررسی کنید و دوباره «ورود» را بزنید.');
    });
}

// The page was reloaded without a connection: keep trying with the saved session instead of asking for the password.
function retryRestore() {
    setLoginBusy(true, true);
    showLoginError('اتصال به سرور برقرار نیست. به محض وصل شدن، خودکار وارد می‌شوید…');
    setTimeout(() => { loginBusy = false; login({ restore: true }); }, 3000);
}

async function logout() {
    const waiting = OfflineQueue.size();
    if (!await uiConfirm(waiting ? `${fmtNum(waiting)} امتیاز هنوز ارسال نشده است و تا ورود بعدی شما روی همین دستگاه می‌ماند. خارج می‌شوید؟` : 'از حساب خود خارج می‌شوید؟', { ok: 'خروج', danger: true })) return;
    Auth.clear();
    window.location.reload();
}

function updateHeaderUI() {
    document.getElementById('orgTitle').innerText = currentTitle || 'اپراتور';
    document.getElementById('opOrgName').innerText = currentOrgName || '';
    const logo = document.getElementById('opLogo');
    const logoHtml = currentLogo ? `<img src="${esc(safeUrl(currentLogo))}" alt="">` : esc(monogram(currentOrgName || currentTitle));
    if (logo.dataset.html !== logoHtml) { logo.innerHTML = logoHtml; logo.dataset.html = logoHtml; }
    logo.classList.toggle('has-img', !!currentLogo);
    document.querySelectorAll('.nav-analysis').forEach(a => { a.href = `analysis.html?id=${encodeURIComponent(campId)}#t=${encodeURIComponent(Auth.get())}`; });
    
    const userContainer = document.getElementById('userInfoContainer');
    if (currentUser && userContainer) {
        let roleLabel = 'اپراتور';
        if (currentUser.role === 'head_referee') { roleLabel = 'سرداور'; }
        else if (currentUser.role === 'referee') { roleLabel = 'داور'; }
        
        const name = (currentUser.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : currentUser.username) || 'کاربر';
        const photoHtml = getUserAvatarHtml(currentUser, 38);

        userContainer.innerHTML = `${getUserAvatarHtml(currentUser, 36)}
            <span class="op-user"><b>${esc(name)}</b><small>${roleLabel}</small></span>`;
    }
    
    if (typeof refreshIcons === 'function') refreshIcons();
    
    const fieldBtn = document.getElementById('btnFieldJudging');
    if (currentUser && (currentUser.role === 'referee' || currentUser.role === 'head_referee')) {
        if(fieldBtn) fieldBtn.style.display = '';
        document.querySelectorAll('.nav-judging').forEach(b => { b.hidden = false; });
    } else {
        if(fieldBtn) fieldBtn.style.display = 'none';
    }

    if (currentUser && currentUser.role === 'referee') {
        const btnSet = document.getElementById('btnSettings');
        if (btnSet) btnSet.style.display = 'none';
        const btnMan = document.getElementById('btnManage');
        if (btnMan) btnMan.style.display = 'none';
    }
}

// The theme button and the language menu move from the page corner into the top bar.
function dockCornerControls() {
    const end = document.getElementById('opEnd');
    const before = document.getElementById('userInfoContainer');
    document.querySelectorAll('body > .theme-toggle, body > .lang-picker, body > .conn-status').forEach(el => {
        el.classList.remove('lang-fixed');
        end.insertBefore(el, before);
    });
    // Phones have no room for the language menu in the bar: it is under «بیشتر».
    const more = document.querySelector('.op-phone');
    if (!more.querySelector('.lang-picker')) more.appendChild(I18N.picker('lang-picker'));
}

function renderDashboard() {
    renderStagesButtons();
    renderPreviewBoard();
}

function getUserAvatarHtml(user, size = 38) {
    if (!user) return '';
    const photo = user.profilePic || user.photo || user.avatar || user.image;
    const name = (user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : user.username) || 'کاربر';
    const role = user.role || 'operator';
    const gradient = 'var(--primary)';
    
    if (photo) {
        return `
                    <div class="user-avatar-badge" role="button" tabindex="0" onclick="openProfilePicModal()" title="عکس پروفایل ${esc(name)} (کلیک برای ویرایش)" style="position: relative; width: ${size}px; height: ${size}px; border-radius: 50%; cursor: pointer; flex-shrink: 0;">
                        <img src="${esc(safeUrl(photo))}" alt="${esc(name)}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 2px solid var(--glass-border); display: block;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                        <div style="display: none; width: 100%; height: 100%; border-radius: 50%; background: ${gradient}; border: 2px solid var(--glass-border); align-items: center; justify-content: center; color: #fff;">
                            <i data-lucide="user" style="width: ${Math.round(size * 0.52)}px; height: ${Math.round(size * 0.52)}px;"></i>
                        </div>
                    </div>
                `;
    } else {
        return `
                    <div class="user-avatar-badge" role="button" tabindex="0" onclick="openProfilePicModal()" title="عکس پروفایل ${esc(name)} (کلیک برای ثبت عکس)" style="width: ${size}px; height: ${size}px; border-radius: 50%; background: ${gradient}; border: 2px solid var(--glass-border); display: flex; align-items: center; justify-content: center; flex-shrink: 0; color: #fff; cursor: pointer;">
                        <i data-lucide="user" style="width: ${Math.round(size * 0.52)}px; height: ${Math.round(size * 0.52)}px;"></i>
                    </div>
                `;
    }
}
