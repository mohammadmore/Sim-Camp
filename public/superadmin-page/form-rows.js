// Camp form: one row per team, stage and user.

function addTeam(name = '', color = COLORS[Math.floor(Math.random() * COLORS.length)], id = '', score = 0, stageScores = {}, scoreLogs = [], image = '', happyImage = '', sadImage = '', judgeStageScores = {}) {
    if(!id) id = 't_' + Math.random().toString(36).substr(2, 9);
    const list = document.getElementById('teamsList');
    const item = document.createElement('div');
    item.className = 'dynamic-item team-item';
    item.dataset.id = id;
    item.dataset.score = score;
    item.dataset.stagescores = JSON.stringify(stageScores);
    item.dataset.scorelogs = JSON.stringify(scoreLogs);
    item.dataset.judgestagescores = JSON.stringify(judgeStageScores);
    item.innerHTML = `
                <div class="item-main">
                    <div class="item-line">
                        <div class="color-btn" role="button" tabindex="0" style="background-color: ${safeColor(color)};" data-value="${esc(color)}" onclick="openColorPicker(this)" title="انتخاب رنگ تیم"></div>
                        <input type="text" class="t-name" placeholder="نام تیم" value="${esc(name)}">
                        <div class="item-tools">
                            <button type="button" onclick="moveItemUp(this)" class="icon-btn" title="انتقال به بالا">▲</button>
                            <button type="button" onclick="moveItemDown(this)" class="icon-btn" title="انتقال به پایین">▼</button>
                            <button type="button" onclick="confirmRemoveItem(this, 'team')" class="icon-btn remove-btn" title="حذف تیم">×</button>
                        </div>
                    </div>
                    <details class="team-images" ${image || happyImage || sadImage ? 'open' : ''}>
                    <summary>تصاویر تیم (اختیاری)${image || happyImage || sadImage ? ' — تنظیم شده' : ''}</summary>
                    <!-- عکس اصلی تیم ۱۶:۹ -->
                        <div class="img-row">
                            <div class="t-img-thumb" title="پیش‌نمایش عکس اصلی ۱۶:۹">${image ? `<img src="${esc(safeUrl(image))}" onerror="this.style.display='none'">` : `<i data-lucide="image"></i>`}<span class="t-img-badge">16:9</span></div>
                            <input type="text" class="t-image" placeholder="عکس اصلی ۱۶:۹ (پیش‌فرض)" value="${esc(image)}" oninput="updateTeamImgThumb(this)">
                            <button type="button" class="icon-btn" onclick="triggerSuperPhotoInput(this)" title="آپلود عکس از فایل (نسبت ۱۶:۹)"><i data-lucide="upload"></i> آپلود</button>
                            <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearSuperPhoto(this)" title="حذف عکس" style="display: ${image ? 'inline-flex' : 'none'};">✕</button>
                            <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleSuperPhotoSelected(this, '.t-image')">
                        </div>
                    <!-- عکس‌های واکنشی اختیاری (خوشحالی و ناراحتی) -->
                    <div class="t-react-box">
                        <span>عکس‌های واکنش امتیاز (اختیاری ۱۶:۹ - در صورت خالی بودن، عکس اصلی استفاده می‌شود):</span>
                        <div class="img-row">
                            <div class="t-img-thumb" title="پیش‌نمایش عکس خوشحالی">${happyImage ? `<img src="${esc(safeUrl(happyImage))}" onerror="this.style.display='none'">` : `<span><i data-lucide="smile"></i></span>`}</div>
                            <input type="text" class="t-happy-image" placeholder="عکس حالت خوشحالی (+)" value="${esc(happyImage)}" oninput="updateTeamImgThumb(this)">
                            <button type="button" class="icon-btn" onclick="triggerSuperPhotoInput(this)" title="آپلود عکس خوشحالی"><i data-lucide="upload"></i> آپلود</button>
                            <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearSuperPhoto(this)" title="حذف عکس" style="display: ${happyImage ? 'inline-flex' : 'none'};">✕</button>
                            <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleSuperPhotoSelected(this, '.t-happy-image')">
                        </div>
                        <div class="img-row">
                            <div class="t-img-thumb" title="پیش‌نمایش عکس ناراحتی">${sadImage ? `<img src="${esc(safeUrl(sadImage))}" onerror="this.style.display='none'">` : `<span><i data-lucide="frown"></i></span>`}</div>
                            <input type="text" class="t-sad-image" placeholder="عکس حالت ناراحتی (-)" value="${esc(sadImage)}" oninput="updateTeamImgThumb(this)">
                            <button type="button" class="icon-btn" onclick="triggerSuperPhotoInput(this)" title="آپلود عکس ناراحتی"><i data-lucide="upload"></i> آپلود</button>
                            <button type="button" class="icon-btn remove-btn t-clear-img-btn" onclick="clearSuperPhoto(this)" title="حذف عکس" style="display: ${sadImage ? 'inline-flex' : 'none'};">✕</button>
                            <input type="file" accept="image/*" class="t-photo-file-input" style="display: none;" onchange="handleSuperPhotoSelected(this, '.t-sad-image')">
                        </div>
                    </div>
                    </details>
                </div>
            `;
    list.appendChild(item);
    if(typeof refreshIcons === 'function') refreshIcons();
}

function addStage(name = '', id = '', unit = 'points', timeOrder = 'asc', multiplier = 1) {
    if(!id) id = 's_' + Math.random().toString(36).substr(2, 9);
    let unitVal = 'points';
    if (unit === 'time') {
        unitVal = (timeOrder === 'desc') ? 'time_desc' : 'time_asc';
    }
    const list = document.getElementById('stagesList');
    const item = document.createElement('div');
    item.className = 'dynamic-item';
    item.dataset.id = id;
    item.innerHTML = `
                <div class="stage-grid">
                    <input type="text" class="stage-name-input" placeholder="نام مرحله" value="${esc(name)}">
                    <select class="stage-unit-select settings-input" title="واحد سنجش مرحله">
                        <option value="points" ${unitVal === 'points' ? 'selected' : ''}>امتیاز (بیشترین = برتر)</option>
                        <option value="time_asc" ${unitVal === 'time_asc' ? 'selected' : ''}>زمان - سرعت عمل (کمترین زمان = برتر)</option>
                        <option value="time_desc" ${unitVal === 'time_desc' ? 'selected' : ''}>زمان - استقامت (بیشترین زمان = برتر)</option>
                    </select>
                    <label class="stage-mult" title="ضریب مرحله (مثلاً ۱ یا ۲ - در مسابقه پلکانی امتیازات مرحله در این ضریب ضرب می‌شوند)">
                        <span>ضریب:</span>
                        <input type="number" step="0.5" min="0.1" class="stage-multiplier-input" placeholder="۱" value="${multiplier !== undefined ? multiplier : 1}">
                    </label>
                    <div class="item-tools">
                        <button type="button" onclick="moveItemUp(this)" class="icon-btn" title="انتقال به بالا">▲</button>
                        <button type="button" onclick="moveItemDown(this)" class="icon-btn" title="انتقال به پایین">▼</button>
                        <button type="button" onclick="confirmRemoveItem(this, 'stage')" class="icon-btn remove-btn" title="حذف مرحله">×</button>
                    </div>
                </div>
            `;
    list.appendChild(item);
    noteTimeStages('stagesList', 'campType');
}

function addUser(firstName = '', lastName = '', username = '', password = '', role = 'operator', profilePic = '', id = '', hasPassword = false) {
    if(!id) id = 'u_' + Math.random().toString(36).substr(2, 9);
    const list = document.getElementById('usersList');
    const item = document.createElement('div');
    item.className = 'dynamic-item user-item';
    item.dataset.id = id;
    item.dataset.hasPassword = hasPassword ? '1' : '';
    item.innerHTML = `
                <div class="user-side">
                    <div class="u-pic-circle">
                        ${profilePic ? `<img src="${esc(safeUrl(profilePic))}" onerror="this.style.display='none'">` : `<i data-lucide="user" style="width: 22px; height: 22px; opacity: 0.6;"></i>`}
                    </div>
                    <button type="button" onclick="confirmRemoveItem(this, 'user')" class="icon-btn remove-btn" title="حذف کاربر">×</button>
                </div>
                <div class="user-fields">
                    <div class="user-grid">
                        <input type="text" class="u-first" placeholder="نام" value="${esc(firstName)}">
                        <input type="text" class="u-last" placeholder="نام خانوادگی" value="${esc(lastName)}">
                        <select class="u-role settings-input">
                            <option value="operator" ${role === 'operator' ? 'selected' : ''}>اپراتور</option>
                            <option value="head_referee" ${role === 'head_referee' ? 'selected' : ''}>سرداور</option>
                            <option value="referee" ${role === 'referee' ? 'selected' : ''}>داور</option>
                        </select>
                        <input type="text" class="u-user" placeholder="نام کاربری" value="${esc(username)}" dir="ltr">
                        <input type="password" class="u-pass" placeholder="${hasPassword ? 'بدون تغییر' : 'رمز عبور'}" value="${esc(password)}" autocomplete="new-password">
                    </div>
                    <div class="img-row" style="margin-top: 0;">
                        <input type="text" class="u-pic" placeholder="لینک عکس پروفایل" value="${esc(profilePic)}" oninput="updateUserPicCircle(this)">
                        <button type="button" class="icon-btn" onclick="triggerUserPhotoInput(this)" title="آپلود عکس از فایل"><i data-lucide="upload"></i> آپلود</button>
                        <button type="button" class="icon-btn remove-btn u-clear-pic-btn" onclick="clearUserPhoto(this)" title="حذف عکس" style="display: ${profilePic ? 'inline-flex' : 'none'};">✕</button>
                        <input type="file" accept="image/*" class="u-photo-file-input" style="display: none;" onchange="handleUserPhotoSelected(this)">
                    </div>
                </div>
            `;
    list.appendChild(item);
    if(typeof refreshIcons === 'function') refreshIcons();
}
