// The camp form: opening, checking and saving (merged with the operator's edits).

function openSetupMode(campId) {
    document.body.style.overflow = 'hidden';
    showModal('setupModal', 'flex');
    const setupEl = document.getElementById('setupSection');
    if (setupEl) setupEl.scrollTop = 0;
    const setupModal = document.getElementById('setupModal');
    if (setupModal) setupModal.scrollTop = 0;
    document.getElementById('result').style.display = 'none';
    
    const listTeams = document.getElementById('teamsList');
    const listStages = document.getElementById('stagesList');
    const listUsers = document.getElementById('usersList');
    listTeams.innerHTML = '';
    listStages.innerHTML = '';
    listUsers.innerHTML = '';
    
    if (campId) {
        document.getElementById('setupFormTitle').innerText = 'ویرایش مسابقه';
        document.getElementById('saveCampBtn').innerText = 'ذخیره تغییرات';
        showCampLinkMode(campId);
        
        fetch(`/superadmin/camps/${campId}`)
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const c = data.camp;
                document.getElementById('editCampId').value = c.id;
                document.getElementById('orgName').value = c.orgName;
                document.getElementById('campTitle').value = c.title || '';
                document.getElementById('opPassword').value = '';
                document.getElementById('opPassword').placeholder = c.hasPassword ? 'بدون تغییر (برای تغییر رمز جدید وارد کنید)' : 'رمز عبور اپراتور';
                document.getElementById('campType').value = c.campType || 'simple';
                if (document.getElementById('tieredPointsLadder')) {
                    document.getElementById('tieredPointsLadder').value = (c.tieredPointsLadder && Array.isArray(c.tieredPointsLadder)) ? c.tieredPointsLadder.join(', ') : '500, 400, 300, 200, 100';
                }
                toggleUsersSection();
                
                document.getElementById('fieldJudgingMode').value = c.fieldJudgingMode || 'free';
                toggleFieldJudgingSettings();
                const vals = c.fieldJudgingValues && Array.isArray(c.fieldJudgingValues) ? c.fieldJudgingValues.join(', ') : '5, 10, 15, 20';
                document.getElementById('fieldJudgingValuesInput').value = vals;
                currentPosTags = (c.positiveTags && Array.isArray(c.positiveTags) && c.positiveTags.length > 0) ? [...c.positiveTags] : ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
                currentNegTags = (c.negativeTags && Array.isArray(c.negativeTags) && c.negativeTags.length > 0) ? [...c.negativeTags] : ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
                renderPosTags();
                renderNegTags();

                // Handle Logo
                if (c.logo && c.logo.startsWith('data:image')) {
                    setLogoMode('upload');
                    document.getElementById('logoBase64').value = c.logo;
                } else {
                    setLogoMode('url');
                    document.getElementById('logoUrl').value = c.logo || '';
                }
                updatePreview();

                c.teams.forEach(t => {
                    addTeam(t.name, t.color, t.id, t.score, t.stageScores, t.scoreLogs, t.image || '', t.happyImage || '', t.sadImage || '', t.judgeStageScores || {});
                });
                c.stages.forEach(s => addStage(s.name, s.id, s.unit, s.timeOrder, s.multiplier));
                if(c.users) c.users.forEach(u => addUser(u.firstName, u.lastName, u.username, '', u.role, u.profilePic, u.id, !!u.hasPassword));
                SAF.onCampLoaded(c);
                takeSetupBase();
                FormGuard.reset('setup');
            }
        });
    } else {
        document.getElementById('setupFormTitle').innerText = 'مسابقه جدید';
        showCampLinkMode(null);
        document.getElementById('saveCampBtn').innerText = 'ایجاد لینک اختصاصی';
        document.getElementById('editCampId').value = '';
        document.getElementById('campType').value = 'simple';
        if (document.getElementById('tieredPointsLadder')) {
            document.getElementById('tieredPointsLadder').value = '500, 400, 300, 200, 100';
        }
        toggleUsersSection();
        document.getElementById('fieldJudgingMode').value = 'free';
        toggleFieldJudgingSettings();
        document.getElementById('fieldJudgingValuesInput').value = '5, 10, 15, 20';
        currentPosTags = ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
        currentNegTags = ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
        renderPosTags();
        renderNegTags();
        document.getElementById('orgName').value = '';
        document.getElementById('campTitle').value = '';
        document.getElementById('opPassword').value = '';
        document.getElementById('opPassword').placeholder = 'رمز عبور اپراتور';
        document.getElementById('logoUrl').value = '';
        document.getElementById('logoBase64').value = '';
        setLogoMode('url');
        updatePreview();
        addTeam(); addStage(); addUser();
        SAF.onNewCamp();
        FormGuard.reset('setup');
    }
}

async function backToDashboard(force) {
    if (force !== true && !await FormGuard.confirmDiscard('setup')) return;
    FormGuard.reset('setup');
    const sm = document.getElementById('setupModal');
    if (sm) {
        sm.style.display = 'none';
        sm.classList.remove('closing');
    }
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'instant' });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
    }, 50);
    loadCamps();
}

function toggleUsersSection() {
    const campType = document.getElementById('campType').value;
    const usersSection = document.getElementById('usersSectionWrapper');
    const tieredSec = document.getElementById('tieredSettingsSection');
    const withUsers = campType === 'professional' || campType === 'tiered';
    usersSection.style.display = withUsers ? 'block' : 'none';
    // The "users" jump link only makes sense when the users section is shown.
    const jump = document.getElementById('jumpUsers');
    if (jump) jump.style.display = withUsers ? '' : 'none';
    if (tieredSec) {
        tieredSec.style.display = (campType === 'tiered') ? 'block' : 'none';
    }
}

function validateData(teams, stages = [], users = []) {
    document.querySelectorAll('.dynamic-item').forEach(el => {
        el.style.border = '';
        el.style.boxShadow = '';
    });

    let errors = [];
    let errorIds = new Set();

    const nameMap = new Map();
    const colorMap = new Map();
    for (let t of teams) {
        if (!nameMap.has(t.name)) nameMap.set(t.name, []);
        nameMap.get(t.name).push(t);
        
        if (!colorMap.has(t.color)) colorMap.set(t.color, []);
        colorMap.get(t.color).push(t);
    }
    for (let [name, tms] of nameMap.entries()) {
        if (tms.length > 1) {
            errors.push(`نام تیم "${name}" تکراری است.`);
            tms.forEach(t => errorIds.add(t.id));
        }
    }
    for (let [color, tms] of colorMap.entries()) {
        if (tms.length > 1) {
            const teamNames = tms.map(t => t.name).join(' و ');
            errors.push(`رنگ تکراری برای تیم‌های: ${teamNames}`);
            tms.forEach(t => errorIds.add(t.id));
        }
    }

    const stageNameMap = new Map();
    for (let s of stages) {
        if (!stageNameMap.has(s.name)) stageNameMap.set(s.name, []);
        stageNameMap.get(s.name).push(s);
    }
    for (let [name, stgs] of stageNameMap.entries()) {
        if (stgs.length > 1) {
            errors.push(`نام مرحله "${name}" تکراری است.`);
            stgs.forEach(s => errorIds.add(s.id));
        }
    }

    const usernameMap = new Map();
    for (let u of users) {
        if (!usernameMap.has(u.username)) usernameMap.set(u.username, []);
        usernameMap.get(u.username).push(u);
    }
    for (let [username, usrs] of usernameMap.entries()) {
        if (usrs.length > 1) {
            errors.push(`نام کاربری "${username}" تکراری است.`);
            usrs.forEach(u => errorIds.add(u.id));
        }
    }

    if (errors.length > 0) {
        let firstErrorEl = null;
        errorIds.forEach(id => {
            const el = document.querySelector(`.dynamic-item[data-id="${id}"]`);
            if (el) {
                el.style.border = '2px solid #ff4c4c';
                el.style.boxShadow = '0 0 10px rgba(255, 76, 76, 0.4)';
                el.style.borderRadius = '10px';
                if (!firstErrorEl) firstErrorEl = el;
            }
        });
        return { message: "خطاهای زیر یافت شد:\n\n" + errors.join('\n'), element: firstErrorEl };
    }

    return null;
}

// The camp form as the server gets it. Also taken when the form opens (setupBase), so only real changes are applied.
function collectSetup() {            const campId = document.getElementById('editCampId').value;
    const orgName = document.getElementById('orgName').value;
    const campTitle = document.getElementById('campTitle').value;
    const campType = document.getElementById('campType').value;
    const password = document.getElementById('opPassword').value;
    const logo = logoMode === 'url' ? document.getElementById('logoUrl').value : document.getElementById('logoBase64').value;
    
    const teamElements = document.querySelectorAll('#teamsList .dynamic-item');
    const teams = Array.from(teamElements).map(el => {
        const nameInput = el.querySelector('.t-name') || el.querySelector('input');
        const imageInput = el.querySelector('.t-image');
        const colorBtn = el.querySelector('.color-btn');
        const happyImgInput = el.querySelector('.t-happy-image');
        const sadImgInput = el.querySelector('.t-sad-image');
        return { 
            id: el.dataset.id, 
            name: nameInput ? nameInput.value.trim() : '', 
            color: colorBtn ? colorBtn.dataset.value : '#3b82f6', 
            image: imageInput ? imageInput.value.trim() : '',
            happyImage: happyImgInput ? happyImgInput.value.trim() : '',
            sadImage: sadImgInput ? sadImgInput.value.trim() : ''
        };
    }).filter(t => t.name !== '');

    const stageElements = document.querySelectorAll('#stagesList .dynamic-item');
    const stages = Array.from(stageElements).map(el => {
        const input = el.querySelector('.stage-name-input') || el.querySelector('input');
        const unitSelect = el.querySelector('.stage-unit-select');
        const multInput = el.querySelector('.stage-multiplier-input');
        const multiplier = multInput ? (parseFloat(multInput.value) || 1) : 1;
        let unit = 'points';
        let timeOrder = 'desc';
        if (unitSelect) {
            if (unitSelect.value === 'time_asc') { unit = 'time'; timeOrder = 'asc'; }
            else if (unitSelect.value === 'time_desc') { unit = 'time'; timeOrder = 'desc'; }
            else { unit = 'points'; timeOrder = 'desc'; }
        }
        return {
            id: el.dataset.id,
            name: input ? input.value.trim() : '',
            unit: unit,
            timeOrder: timeOrder,
            multiplier: multiplier > 0 ? multiplier : 1
        };
    }).filter(s => s.name !== '');

    const userElements = document.querySelectorAll('#usersList .dynamic-item');
    const users = Array.from(userElements).map(el => {
        return {
            id: el.dataset.id,
            firstName: el.querySelector('.u-first').value.trim(),
            lastName: el.querySelector('.u-last').value.trim(),
            username: el.querySelector('.u-user').value.trim(),
            password: el.querySelector('.u-pass').value.trim(),
            hasPassword: el.dataset.hasPassword === '1',
            role: el.querySelector('.u-role').value,
            profilePic: el.querySelector('.u-pic').value.trim()
        };
    }).filter(u => u.username !== '' && (u.password !== '' || u.hasPassword));

    const fieldJudgingMode = document.getElementById('fieldJudgingMode').value;
    const rawVals = document.getElementById('fieldJudgingValuesInput').value;
    const fieldJudgingValues = numberList(rawVals).map(x => parseInt(x)).filter(x => !isNaN(x) && x > 0);

    const rawLadder = document.getElementById('tieredPointsLadder') ? document.getElementById('tieredPointsLadder').value : '500, 400, 300, 200, 100';
    const cleanLadder = numberList(rawLadder).map(x => parseInt(x)).filter(x => !isNaN(x));

    const campData = {
        campId: campId || null,
        orgName: orgName, 
        title: campTitle,
        campType: campType,
        tieredPointsLadder: cleanLadder.length > 0 ? cleanLadder : [500, 400, 300, 200, 100],
        logo: logo,
        password: password, 
        teams: teams, 
        stages: stages,
        users: users,
        fieldJudgingMode: fieldJudgingMode || 'free',
        fieldJudgingValues: fieldJudgingValues.length > 0 ? fieldJudgingValues : [5, 10, 15, 20],
        positiveTags: currentPosTags,
        negativeTags: currentNegTags
    };
    return Object.assign(campData, SAF.extraForSave());
}

let setupBase = null;

function takeSetupBase() {
    const { campId, password, notify, ownerId, ...base } = collectSetup();
    setupBase = { base, notify: JSON.stringify(notify), ownerId };
}

function createCamp() {
    const campData = collectSetup();
    const { campId, teams, stages, users } = campData;
    if(!campData.orgName || (!campData.password && !campId)) return uiAlert("نام سازمان و رمز عبور الزامی است.");
    if(!campData.title) return uiAlert("عنوان مسابقه الزامی است.");
    if(teams.length < 2) return uiAlert("حداقل ۲ تیم وارد کنید.");
    if(stages.length < 1) return uiAlert("حداقل ۱ مرحله وارد کنید.");

    const validationError = validateData(teams, stages, users);
    if (validationError) {
        showFloatingError(validationError.message);
        if (validationError.element) {
            setTimeout(() => validationError.element.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
        }
        return;
    }

    const customId = campId ? '' : normalizeCustomId(document.getElementById('customCampId').value);
    if (customId && !CAMP_ID_RE.test(customId)) {
        showFloatingError(CAMP_ID_HELP);
        document.getElementById('customCampId').focus();
        return;
    }
    if (customId) campData.customId = customId;
    if (campId && setupBase) {
        // Sections opened later (advanced settings) bring their own starting values.
        campData.base = Object.assign({}, setupBase.base, SAF.advancedBase());
        if (JSON.stringify(campData.notify) === setupBase.notify) delete campData.notify;
        if (campData.ownerId === setupBase.ownerId) delete campData.ownerId;
    }

    fetch('/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campData)
    })
    .then(res => res.json())
    .then(data => {
        if(!data.success) {
            showFloatingError("ذخیره انجام نشد: " + (data.message || data.error || 'خطای نامشخص'));
            return;
        }
        if(data.success) {
            FormGuard.reset('setup');
            loadCamps();
            if (campId) {
                window.showToast("تغییرات با موفقیت ذخیره شد.", 'success');
                backToDashboard(true);
            } else {
                // New camp: keep the form open with the links, then allow editing it right away.
                document.getElementById('editCampId').value = data.campId;
                takeSetupBase();
                document.getElementById('setupFormTitle').innerText = 'ویرایش مسابقه';
                showCampLinkMode(data.campId);
                const link = `operator.html?id=${data.campId}`;
                document.getElementById('result').style.display = 'block';
                document.getElementById('operatorLink').href = link;
                document.getElementById('operatorLink').innerText = appUrl(link);
                window.showToast("مسابقه ساخته شد. لینک‌ها را از «لینک‌ها و QR» در داشبورد هم می‌توانید بگیرید.", 'success');
            }
        }
    });
}
