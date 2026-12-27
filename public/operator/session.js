// Signing in and out, and the header that shows who is signed in.

let sessionEnded = false;

window.onAuthExpired = function () {
    if (sessionEnded) return;
    sessionEnded = true;
    Auth.clear();
    uiAlert('نشست شما منقضی شده یا دسترسی شما تغییر کرده است. لطفاً دوباره وارد شوید.\nاگر امتیازی در صف ارسال باشد، بعد از ورود خودکار فرستاده می‌شود.').then(() => window.location.reload());
};

function login(opts) {
    const restore = !!(opts && opts.restore);
    const username = document.getElementById('opUsername').value.trim();
    const password = document.getElementById('opPassword').value;
    const err = document.getElementById('errorMsg');
    
    if (!restore && !username) {
        if (err) { err.innerText = "لطفا نام کاربری را وارد کنید"; err.style.display = 'block'; }
        return;
    }
    
    fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(restore ? { id: campId, token: Auth.get() } : { id: campId, password: password, username: username })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            try {
                if (data.token) Auth.set(data.token);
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

                if (currentUser && currentUser.role === 'referee') {
                    document.getElementById('operatorSection').style.display = 'none';
                    openFieldJudging();
                    Help.once('referee', 'راهنمای داوری', REFEREE_HELP);
                } else {
                    document.getElementById('operatorSection').style.display = 'block';
                    renderDashboard();
                    Help.once('operator', 'راهنمای پنل اپراتور', OPERATOR_HELP);
                }
            } catch (e) {
                console.error("Login initialization error:", e);
                if (err) { err.innerText = "خطا در بارگذاری پنل: " + (e.message || e); err.style.display = 'block'; }
                document.getElementById('loginSection').style.display = 'block';
            }
        } else {
            if (restore) Auth.clear();
            if (err) {
                err.innerText = data.message || "نام کاربری یا رمز عبور اشتباه است یا مسابقه یافت نشد!";
                err.style.display = 'block';
            }
        }
    })
    .catch(errFetch => {
        console.error("Login fetch error:", errFetch);
        if (err) { err.innerText = "خطا در برقراری ارتباط با سرور"; err.style.display = 'block'; }
    });
}

function logout() {
    Auth.clear();
    window.location.reload();
}

function updateHeaderUI() {
    document.getElementById('orgTitle').innerText = (currentTitle || 'اپراتور') + ' - ' + (currentOrgName || '');
    
    const userContainer = document.getElementById('userInfoContainer');
    if (currentUser && userContainer) {
        let roleIcon = 'user';
        let roleLabel = 'اپراتور';
        if (currentUser.role === 'head_referee') { roleIcon = 'award'; roleLabel = 'سرداور'; }
        else if (currentUser.role === 'referee') { roleIcon = 'check-circle'; roleLabel = 'داور'; }
        
        const name = (currentUser.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : currentUser.username) || 'کاربر';
        const photoHtml = getUserAvatarHtml(currentUser, 38);

        userContainer.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 10px; background: var(--input-bg); padding: 5px 15px; border-radius: 30px; border: 1px solid var(--glass-border); box-shadow: var(--glass-shadow);">
                        ${photoHtml}
                        <span style="font-weight: bold; font-size: 16px; color: var(--text-color);">${esc(name)}</span>
                        <span style="font-size: 12px; opacity: 0.85; display: flex; align-items: center; gap: 4px; background: var(--glass-bg); padding: 3px 8px; border-radius: 12px; border: 1px solid var(--glass-border);"><i data-lucide="${roleIcon}" style="width:14px; height:14px;"></i> ${roleLabel}</span>
                    </div>
                `;
    }
    
    if (typeof refreshIcons === 'function') refreshIcons();
    
    const fieldBtn = document.getElementById('btnFieldJudging');
    if (currentUser && (currentUser.role === 'referee' || currentUser.role === 'head_referee')) {
        if(fieldBtn) fieldBtn.style.display = 'flex';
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

function renderDashboard() {
    renderStagesButtons();
    renderPreviewBoard();
}

function getUserAvatarHtml(user, size = 38) {
    if (!user) return '';
    const photo = user.profilePic || user.photo || user.avatar || user.image;
    const name = (user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : user.username) || 'کاربر';
    const role = user.role || 'operator';
    const gradient = role === 'head_referee' 
        ? 'linear-gradient(135deg, #f59e0b, #d97706)' 
        : (role === 'referee' ? 'linear-gradient(135deg, #3b82f6, #8b5cf6)' : 'linear-gradient(135deg, #10b981, #059669)');
    
    if (photo) {
        return `
                    <div class="user-avatar-badge" onclick="openProfilePicModal()" title="عکس پروفایل ${esc(name)} (کلیک برای ویرایش)" style="position: relative; width: ${size}px; height: ${size}px; border-radius: 50%; cursor: pointer; flex-shrink: 0; box-shadow: 0 2px 8px rgba(0,0,0,0.18);">
                        <img src="${esc(safeUrl(photo))}" alt="${esc(name)}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover; border: 2px solid var(--glass-border); display: block;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                        <div style="display: none; width: 100%; height: 100%; border-radius: 50%; background: ${gradient}; border: 2px solid var(--glass-border); align-items: center; justify-content: center; color: #fff;">
                            <i data-lucide="user" style="width: ${Math.round(size * 0.52)}px; height: ${Math.round(size * 0.52)}px;"></i>
                        </div>
                    </div>
                `;
    } else {
        return `
                    <div class="user-avatar-badge" onclick="openProfilePicModal()" title="عکس پروفایل ${esc(name)} (کلیک برای ثبت عکس)" style="width: ${size}px; height: ${size}px; border-radius: 50%; background: ${gradient}; border: 2px solid var(--glass-border); display: flex; align-items: center; justify-content: center; flex-shrink: 0; box-shadow: 0 2px 8px rgba(0,0,0,0.18); color: #fff; cursor: pointer;">
                        <i data-lucide="user" style="width: ${Math.round(size * 0.52)}px; height: ${Math.round(size * 0.52)}px;"></i>
                    </div>
                `;
    }
}
