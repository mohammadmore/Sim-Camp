// Camp settings window: general fields, stages, teams, tags; validation and saving (merged with other people's edits).

// What the settings form edits. Scores are never sent from here.
function settingsSnapshot() {
    return {
        teams: currentTeams.map(t => ({ id: t.id, name: t.name, color: t.color, image: t.image || '', happyImage: t.happyImage || '', sadImage: t.sadImage || '' })),
        stages: currentStages.map(st => ({ id: st.id, name: st.name, unit: st.unit, timeOrder: st.timeOrder, multiplier: st.multiplier })),
        orgName: currentOrgName, title: currentTitle, logo: currentLogo,
        numLang: currentNumLang, dir: currentDir,
        fieldJudgingMode: currentFieldJudgingMode, fieldJudgingValues: currentFieldJudgingValues,
        positiveTags: currentPositiveTags, negativeTags: currentNegativeTags,
        campType: currentCampType, tieredPointsLadder: currentTieredPointsLadder, timeScoring: currentTimeScoring
    };
}

let settingsBase = null; // the values the open form started from

// body: the edited values; base: what they were when the form opened. The server applies only
// the difference, so two managers editing at the same time do not undo each other's work.
function syncData(body, base) {
    return fetch(`/api?id=${campId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, base })
    })
    .then(jsonOrThrow)
    .then(() => fetch(`/api?action=poll&id=${campId}`))
    .then(jsonOrThrow)
    .then(data => {
        if (data.teams) { currentTeams = data.teams; ensureLogsFormat(currentTeams); }
        if (data.stages) currentStages = data.stages;
        ['orgName', 'title', 'logo'].forEach(k => { if (data[k] !== undefined) ({ orgName: v => { currentOrgName = v; }, title: v => { currentTitle = v; }, logo: v => { currentLogo = v; } })[k](data[k]); });
        if (data.numLang) currentNumLang = data.numLang;
        if (data.dir) currentDir = data.dir;
        if (data.fieldJudgingMode) currentFieldJudgingMode = data.fieldJudgingMode;
        if (data.fieldJudgingValues) currentFieldJudgingValues = data.fieldJudgingValues;
        if (data.positiveTags) currentPositiveTags = data.positiveTags;
        if (data.negativeTags) currentNegativeTags = data.negativeTags;
        if (data.campType) currentCampType = data.campType;
        currentTimeScoring = data.timeScoring || 'seconds';
        if (data.tieredPointsLadder) currentTieredPointsLadder = data.tieredPointsLadder;
        return data;
    })
    .catch(e => {
        window.showToast('ذخیره تنظیمات انجام نشد: ' + e.message, 'error');
        throw e;
    });
}

let tempEditPosTags = [];
let tempEditNegTags = [];

function toggleEditFjSettings() {
    const mode = document.getElementById('editFieldJudgingMode').value;
    const sec = document.getElementById('editRestrictedValuesSection');
    if (sec) sec.style.display = mode === 'restricted' ? 'block' : 'none';
}

function renderEditPosTags() {
    const list = document.getElementById('editPosTagsList');
    if (!list) return;
    list.innerHTML = '';
    tempEditPosTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip pos';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="removeEditPosTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function renderEditNegTags() {
    const list = document.getElementById('editNegTagsList');
    if (!list) return;
    list.innerHTML = '';
    tempEditNegTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip neg';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="removeEditNegTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function addEditPosTagFromInput() {
    const input = document.getElementById('editNewPosTagInput');
    const val = input.value.trim();
    if (!val) return;
    if (!tempEditPosTags.includes(val)) {
        tempEditPosTags.push(val);
        renderEditPosTags();
    }
    input.value = '';
}

function addEditNegTagFromInput() {
    const input = document.getElementById('editNewNegTagInput');
    const val = input.value.trim();
    if (!val) return;
    if (!tempEditNegTags.includes(val)) {
        tempEditNegTags.push(val);
        renderEditNegTags();
    }
    input.value = '';
}

function removeEditPosTag(idx) {
    tempEditPosTags.splice(idx, 1);
    renderEditPosTags();
}

function removeEditNegTag(idx) {
    tempEditNegTags.splice(idx, 1);
    renderEditNegTags();
}

function openSettings() {
    if(isLocked) return;
    if (currentUser && currentUser.role === 'referee') {
        showFloatingError("تنظیمات و بارگذاری تصاویر فقط در اختیار سوپرادمین، اپراتور و داور ارشد است.");
        return;
    }
    settingsBase = JSON.parse(JSON.stringify(settingsSnapshot()));
    document.getElementById('editOrgName').value = currentOrgName;
    document.getElementById('editCampTitle').value = currentTitle;
    document.getElementById('editNumLang').value = currentNumLang;
    document.getElementById('editDir').value = currentDir;
    if (currentLogo && currentLogo.startsWith('data:image')) { setLogoMode('upload'); document.getElementById('editLogoBase64').value = currentLogo; } 
    else { setLogoMode('url'); document.getElementById('editLogoUrl').value = currentLogo || ''; }
    updatePreview();
    document.getElementById('editStagesList').innerHTML = '';
    setTimeScoring('editStagesList', 'editCampType', currentTimeScoring);
    currentStages.forEach(s => addEditStage(s.name, s.id, s.unit, s.timeOrder, s.multiplier));
    document.getElementById('editTeamsList').innerHTML = '';
    currentTeams.forEach(t => addEditTeam(t.name, t.color, t.id, t.score, t.scoreLogs, t.stageScores, t.image || '', t.happyImage || '', t.sadImage || '', t.judgeStageScores || {}));

    document.getElementById('editFieldJudgingMode').value = currentFieldJudgingMode || 'free';
    toggleEditFjSettings();
    const vals = (currentFieldJudgingValues && Array.isArray(currentFieldJudgingValues)) ? currentFieldJudgingValues.join(', ') : '5, 10, 15, 20';
    document.getElementById('editFieldJudgingValuesInput').value = vals;
    tempEditPosTags = (currentPositiveTags && Array.isArray(currentPositiveTags) && currentPositiveTags.length > 0) ? [...currentPositiveTags] : ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
    tempEditNegTags = (currentNegativeTags && Array.isArray(currentNegativeTags) && currentNegativeTags.length > 0) ? [...currentNegativeTags] : ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
    renderEditPosTags();
    renderEditNegTags();

    if (document.getElementById('editCampType')) {
        document.getElementById('editCampType').value = currentCampType || 'simple';
        toggleEditTieredSettings();
    }
    if (document.getElementById('editTieredPointsLadder')) {
        document.getElementById('editTieredPointsLadder').value = (currentTieredPointsLadder && Array.isArray(currentTieredPointsLadder)) ? currentTieredPointsLadder.join(', ') : '500, 400, 300, 200, 100';
    }

    noteTimeStages('editStagesList', 'editCampType');
    document.body.style.overflow = 'hidden';
    const sModal = document.getElementById('settingsModal');
    sModal.style.display = 'flex';
    FormGuard.reset('settings');
    const sContent = sModal.querySelector('.modal-content');
    if (sContent) sContent.scrollTop = 0;
}

function toggleEditTieredSettings() {
    const type = document.getElementById('editCampType') ? document.getElementById('editCampType').value : 'simple';
    const sec = document.getElementById('editTieredSection');
    if (sec) sec.style.display = (type === 'tiered') ? 'block' : 'none';
    noteTimeStages('editStagesList', 'editCampType');
}

async function closeSettings(force) {
    if (!force && !await FormGuard.confirmDiscard('settings')) return;
    FormGuard.reset('settings');
    document.body.style.overflow = '';
    document.getElementById('settingsModal').style.display = 'none';
}

function addEditStage(name = '', id = '', unit = 'points', timeOrder = 'asc', multiplier = 1) {
    if(!id) id = 's_' + Math.random().toString(36).substr(2, 9);
    let unitVal = 'points';
    if (unit === 'time') {
        unitVal = (timeOrder === 'desc') ? 'time_desc' : 'time_asc';
    }
    const multVal = (multiplier !== undefined && !isNaN(parseFloat(multiplier)) && parseFloat(multiplier) > 0) ? parseFloat(multiplier) : 1;
    const list = document.getElementById('editStagesList');
    const item = document.createElement('div');
    item.className = 'dynamic-item';
    item.dataset.id = id;
    item.innerHTML = `
                <div class="op-stage-row" style="display: flex; gap: 8px; align-items: center; width: 100%; flex-wrap: wrap;">
                    <input type="text" class="stage-name-input" placeholder="نام مرحله" value="${esc(name)}" style="flex: 2; min-width: 140px;">
                    <select class="stage-unit-select settings-input" style="flex: 1.5; min-width: 180px; margin: 0; padding: 6px 10px; font-size: 14px;" title="واحد سنجش مرحله">
                        <option value="points" ${unitVal === 'points' ? 'selected' : ''}>امتیاز (بیشترین = برتر)</option>
                        <option value="time_asc" ${unitVal === 'time_asc' ? 'selected' : ''}>زمان - سرعت عمل (کمترین زمان = برتر)</option>
                        <option value="time_desc" ${unitVal === 'time_desc' ? 'selected' : ''}>زمان - استقامت (بیشترین زمان = برتر)</option>
                    </select>
                    <div style="display: flex; align-items: center; gap: 4px; background: var(--input-bg); padding: 4px 8px; border-radius: 8px; border: 1px solid var(--glass-border);" title="ضریب مرحله (مثلاً ۱ یا ۲ - در مسابقه پلکانی امتیازات مرحله در این ضریب ضرب می‌شوند)">
                        <span style="font-size: 13px; opacity: 0.85; white-space: nowrap;">ضریب:</span>
                        <input type="number" step="0.5" min="0.1" class="stage-multiplier-input" placeholder="۱" value="${multVal}" style="width: 55px; margin: 0; padding: 4px; text-align: center; font-size: 14px; font-weight: 800; border-radius: 8px;">
                    </div>
                    <div class="op-row-actions" style="display: flex; gap: 4px; align-items: center;">
                        <button type="button" onclick="moveItemUp(this)" class="icon-btn" title="انتقال به بالا">▲</button>
                        <button type="button" onclick="moveItemDown(this)" class="icon-btn" title="انتقال به پایین">▼</button>
                        <button type="button" onclick="confirmRemoveItem(this, 'stage')" class="icon-btn remove-btn" title="حذف مرحله">×</button>
                    </div>
                </div>
            `;
    list.appendChild(item);
    noteTimeStages('editStagesList', 'editCampType');
}

function addEditTeam(name = '', color = COLORS[Math.floor(Math.random() * COLORS.length)], id = '', score = 0, scoreLogs = [], stageScores = {}, image = '', happyImage = '', sadImage = '', judgeStageScores = {}) {
    if(!id) id = 't_' + Math.random().toString(36).substr(2, 9);
    const list = document.getElementById('editTeamsList');
    const item = document.createElement('div'); item.className = 'dynamic-item team-item'; item.dataset.id = id; item.dataset.score = score; item.dataset.scorelogs = JSON.stringify(scoreLogs); item.dataset.stagescores = JSON.stringify(stageScores); item.dataset.judgestagescores = JSON.stringify(judgeStageScores);
    item.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: 8px; width: 100%; padding: 4px;">
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="text" class="t-name" placeholder="نام تیم" value="${esc(name)}" style="flex: 2; min-width: 100px;">
                        <div class="color-btn" role="button" tabindex="0" style="background-color: ${safeColor(color)};" data-value="${esc(color)}" onclick="openColorPicker(this)" title="انتخاب رنگ تیم"></div>
                    </div>
                    
                    <!-- عکس اصلی تیم ۱۶:۹ -->
                    <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                        <div class="t-img-thumb" style="width: 56px; height: 31px; aspect-ratio: 16/9; border-radius: 8px; overflow: hidden; border: 1px solid var(--glass-border); flex-shrink: 0; background: var(--input-bg); display: flex; align-items: center; justify-content: center; position: relative;" title="پیش‌نمایش عکس اصلی ۱۶:۹">
                            ${image ? `<img src="${esc(safeUrl(image))}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'">` : `<i data-lucide="image" style="width: 14px; height: 14px; opacity: 0.5;"></i>`}
                            
                        </div>
                        <input type="text" class="t-image" placeholder="عکس اصلی ۱۶:۹ (پیش‌فرض)" value="${esc(image)}" style="flex: 1; min-width: 120px; margin: 0;" oninput="updateTeamImgThumb(this)">
                        <button type="button" class="icon-btn" onclick="triggerCustomPhotoInput(this)" title="آپلود عکس از فایل (نسبت ۱۶:۹)" style="padding: 5px 9px; font-size: 13px; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap;"><i data-lucide="upload" style="width: 12px; height: 12px;"></i> آپلود</button>
                        <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearCustomPhoto(this)" title="حذف عکس" style="padding: 5px 7px; font-size: 13px; display: ${image ? 'inline-flex' : 'none'};">✕</button>
                        <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleCustomPhotoSelected(this, '.t-image')">
                    </div>

                    <!-- عکس‌های واکنشی اختیاری (خوشحالی و ناراحتی) -->
                    <div style="background: rgba(0,0,0,0.12); padding: 8px 10px; border-radius: 12px; border: 1px dashed var(--glass-border); display: flex; flex-direction: column; gap: 6px;">
                        <span style="font-size: 13px; opacity: 0.85; font-weight: bold; color: var(--text-color);">عکس‌های واکنش امتیاز (اختیاری ۱۶:۹ - در صورت خالی بودن، عکس اصلی استفاده می‌شود):</span>
                        
                        <!-- عکس خوشحالی (+) -->
                        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                            <div class="t-img-thumb" style="width: 46px; height: 26px; aspect-ratio: 16/9; border-radius: 8px; overflow: hidden; border: 1px solid var(--glass-border); flex-shrink: 0; background: var(--input-bg); display: flex; align-items: center; justify-content: center; position: relative;" title="پیش‌نمایش عکس خوشحالی">
                                ${happyImage ? `<img src="${esc(safeUrl(happyImage))}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'">` : `<span style="font-size: 13px;"><i data-lucide="smile"></i></span>`}
                            </div>
                            <input type="text" class="t-happy-image" placeholder="عکس حالت خوشحالی (+)" value="${esc(happyImage)}" style="flex: 1; min-width: 120px; margin: 0; font-size: 13px;" oninput="updateTeamImgThumb(this)">
                            <button type="button" class="icon-btn" onclick="triggerCustomPhotoInput(this)" title="آپلود عکس خوشحالی" style="padding: 4px 8px; font-size: 13px; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap;"><i data-lucide="upload" style="width: 11px; height: 11px;"></i> آپلود</button>
                            <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearCustomPhoto(this)" title="حذف عکس" style="padding: 4px 6px; font-size: 13px; display: ${happyImage ? 'inline-flex' : 'none'};">✕</button>
                            <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleCustomPhotoSelected(this, '.t-happy-image')">
                        </div>

                        <!-- عکس ناراحتی (-) -->
                        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                            <div class="t-img-thumb" style="width: 46px; height: 26px; aspect-ratio: 16/9; border-radius: 8px; overflow: hidden; border: 1px solid var(--glass-border); flex-shrink: 0; background: var(--input-bg); display: flex; align-items: center; justify-content: center; position: relative;" title="پیش‌نمایش عکس ناراحتی">
                                ${sadImage ? `<img src="${esc(safeUrl(sadImage))}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'">` : `<span style="font-size: 13px;"><i data-lucide="frown"></i></span>`}
                            </div>
                            <input type="text" class="t-sad-image" placeholder="عکس حالت ناراحتی (-)" value="${esc(sadImage)}" style="flex: 1; min-width: 120px; margin: 0; font-size: 13px;" oninput="updateTeamImgThumb(this)">
                            <button type="button" class="icon-btn" onclick="triggerCustomPhotoInput(this)" title="آپلود عکس ناراحتی" style="padding: 4px 8px; font-size: 13px; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap;"><i data-lucide="upload" style="width: 11px; height: 11px;"></i> آپلود</button>
                            <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearCustomPhoto(this)" title="حذف عکس" style="padding: 4px 6px; font-size: 13px; display: ${sadImage ? 'inline-flex' : 'none'};">✕</button>
                            <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleCustomPhotoSelected(this, '.t-sad-image')">
                        </div>
                    </div>
                </div>
                <div style="display: flex; flex-direction: column; gap: 4px; align-self: stretch; justify-content: center;">
                    <button onclick="moveItemUp(this.parentElement)" class="icon-btn" title="انتقال به بالا">▲</button>
                    <button onclick="moveItemDown(this.parentElement)" class="icon-btn" title="انتقال به پایین">▼</button>
                    <button onclick="confirmRemoveItem(this, 'team')" class="icon-btn remove-btn" title="حذف تیم">×</button>
                </div>
            `;
    list.appendChild(item);
    if(typeof refreshIcons === 'function') refreshIcons();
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

// A saved row whose name was cleared: it must be named again or removed with its × button, never dropped silently.
function namelessRow() {
    const known = new Set([...currentTeams, ...currentStages].map(x => x.id));
    return [...document.querySelectorAll('#editTeamsList .dynamic-item, #editStagesList .dynamic-item')]
        .map(el => ({ el, input: el.querySelector('.t-name, .stage-name-input') }))
        .find(({ el, input }) => known.has(el.dataset.id) && !input.value.trim());
}

function saveSettings() {
    const nameless = namelessRow();
    if (nameless) {
        showFloatingError('نام یک تیم یا مرحله خالی است. نام را بنویسید یا آن را با دکمه حذف بردارید.');
        nameless.input.scrollIntoView({ block: 'center' });
        nameless.input.focus({ preventScroll: true });
        return;
    }

    const newTeams = Array.from(document.querySelectorAll('#editTeamsList .dynamic-item')).map(el => {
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
    const newStages = Array.from(document.querySelectorAll('#editStagesList .dynamic-item')).map(el => {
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
    
    const validationError = validateData(newTeams, newStages); 
    if (validationError) {
        showFloatingError(validationError.message);
        if (validationError.element) {
            setTimeout(() => validationError.element.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
        }
        return;
    }

    const fjVals = numberList(document.getElementById('editFieldJudgingValuesInput').value).map(x => parseInt(x)).filter(x => !isNaN(x) && x > 0);
    const ladder = numberList(document.getElementById('editTieredPointsLadder').value).map(x => parseInt(x)).filter(x => !isNaN(x));
    const body = {
        teams: newTeams, stages: newStages,
        orgName: document.getElementById('editOrgName').value,
        title: document.getElementById('editCampTitle').value,
        logo: logoMode === 'url' ? document.getElementById('editLogoUrl').value : document.getElementById('editLogoBase64').value,
        numLang: document.getElementById('editNumLang').value,
        dir: document.getElementById('editDir').value,
        fieldJudgingMode: document.getElementById('editFieldJudgingMode').value || 'free',
        fieldJudgingValues: fjVals.length > 0 ? fjVals : [5, 10, 15, 20],
        positiveTags: [...tempEditPosTags], negativeTags: [...tempEditNegTags],
        campType: document.getElementById('editCampType').value,
        tieredPointsLadder: ladder.length > 0 ? ladder : [500, 400, 300, 200, 100],
        timeScoring: timeScoringOf('editStagesList')
    };

    const btn = document.querySelector('.op-sticky-save button');
    btn.disabled = true;
    syncData(body, settingsBase).finally(() => { btn.disabled = false; }).then(() => {
        updateHeaderUI();
        closeSettings(true);
        renderPreviewBoard();
        renderStagesButtons();
        window.showToast("تغییرات با موفقیت ذخیره شد.", "success");
    }).catch(() => {});
}
