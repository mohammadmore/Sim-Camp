// Referee screen: judging stages (own scores, stopwatch, save one / save all).

let currentJudgingTab = 'field';
let currentJudgingStageId = null;

function switchJudgingTab(tab) {
    currentJudgingTab = tab || 'field';
    const fieldBtn = document.getElementById('fjTabFieldBtn');
    const stagesBtn = document.getElementById('fjTabStagesBtn');
    const slider = document.getElementById('fjSegmentSlider');
    const container = document.getElementById('fjSegmentedControl');
    
    if (currentJudgingTab === 'field') {
        if (fieldBtn) fieldBtn.classList.add('active');
        if (stagesBtn) stagesBtn.classList.remove('active');
        const stgCont = document.getElementById('fjStagesJudgingContainer');
        if (stgCont) stgCont.style.display = 'none';
        
        if (fjSelectedTeamId) {
            const sView = document.getElementById('fjSelectedTeamView');
            if (sView) sView.style.display = 'flex';
            const tCont = document.getElementById('fjTeamsContainer');
            if (tCont) tCont.style.display = 'none';
            const bBar = document.getElementById('fjBottomBar');
            if (bBar) bBar.style.display = 'none';
            const bBtn = document.getElementById('fjBackBtn');
            if (bBtn) { bBtn.style.opacity = '1'; bBtn.style.pointerEvents = 'auto'; }
            const selTeam = currentTeams.find(t => t.id === fjSelectedTeamId);
            const mTitle = document.getElementById('fjMainTitle');
            if (mTitle) mTitle.innerText = selTeam ? selTeam.name : 'داوری میدانی';
        } else {
            const sView = document.getElementById('fjSelectedTeamView');
            if (sView) sView.style.display = 'none';
            const tCont = document.getElementById('fjTeamsContainer');
            if (tCont) tCont.style.display = 'grid';
            const bBar = document.getElementById('fjBottomBar');
            if (bBar) bBar.style.display = 'flex';
            const bBtn = document.getElementById('fjBackBtn');
            if (bBtn) { bBtn.style.opacity = '0'; bBtn.style.pointerEvents = 'none'; }
            const mTitle = document.getElementById('fjMainTitle');
            if (mTitle) mTitle.innerText = 'داوری میدانی';
            requestAnimationFrame(() => renderFjOrbs());
        }
    } else {
        if (stagesBtn) stagesBtn.classList.add('active');
        if (fieldBtn) fieldBtn.classList.remove('active');
        const tCont = document.getElementById('fjTeamsContainer');
        if (tCont) tCont.style.display = 'none';
        const sView = document.getElementById('fjSelectedTeamView');
        if (sView) sView.style.display = 'none';
        const bBar = document.getElementById('fjBottomBar');
        if (bBar) bBar.style.display = 'none';
        const bBtn = document.getElementById('fjBackBtn');
        if (bBtn) { bBtn.style.opacity = '0'; bBtn.style.pointerEvents = 'none'; }
        const mTitle = document.getElementById('fjMainTitle');
        if (mTitle) mTitle.innerText = 'داوری مراحل';
        const stgCont = document.getElementById('fjStagesJudgingContainer');
        if (stgCont) stgCont.style.display = 'flex';
        renderStagesJudgingView();
    }
    
    // Update sliding pill position
    if (slider && container) {
        const activeBtn = (currentJudgingTab === 'field') ? fieldBtn : stagesBtn;
        if (activeBtn) {
            const cRect = container.getBoundingClientRect();
            const bRect = activeBtn.getBoundingClientRect();
            const isRtl = document.documentElement.dir === 'rtl' || window.getComputedStyle(container).direction === 'rtl';
            if (isRtl) {
                const offsetRight = cRect.right - bRect.right;
                slider.style.transform = `translateX(${-offsetRight}px)`;
            } else {
                const offsetLeft = bRect.left - cRect.left;
                slider.style.transform = `translateX(${offsetLeft}px)`;
            }
            slider.style.width = `${bRect.width}px`;
        }
    }
    
    if (typeof refreshIcons === 'function') refreshIcons();
}

// What was typed but not saved, per stage and team: it stays when another stage, view or tab is opened.
const fjDrafts = {};
const draftKey = teamId => currentJudgingStageId + '|' + teamId;

function noteDraft(teamId) {
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    const card = document.getElementById('fj_card_' + teamId);
    const crit = {};
    card.querySelectorAll('.fj-crit-input').forEach(i => { crit[i.dataset.crit] = i.value; });
    if (input.value === input.dataset.saved && !card.querySelector('.fj-crit-input')) delete fjDrafts[draftKey(teamId)];
    else fjDrafts[draftKey(teamId)] = { value: input.value, dnf: input.dataset.dnf, crit };
    markDrafts();
}

function restoreDrafts() {
    currentTeams.forEach(t => {
        const d = fjDrafts[draftKey(t.id)], input = document.getElementById('judge_score_' + t.id);
        if (!d || !input) return;
        input.value = d.value;
        input.dataset.dnf = d.dnf;
        input.style.color = d.dnf === 'true' ? '#ef4444' : 'inherit';
        document.querySelectorAll(`#fj_card_${CSS.escape(t.id)} .fj-crit-input`).forEach(i => { if (d.crit[i.dataset.crit] !== undefined) i.value = d.crit[i.dataset.crit]; });
    });
    markDrafts();
}

// The cards with unsaved values, and their number beside the save button.
function markDrafts() {
    let n = 0;
    currentTeams.forEach(t => {
        const card = document.getElementById('fj_card_' + t.id);
        const d = fjDrafts[draftKey(t.id)];
        if (d && !d.queued) n++;
        if (card) card.classList.toggle('unsaved', !!d && !d.queued);
    });
    document.getElementById('fjUnsaved').textContent = n ? `${fmtNum(n, currentNumLang)} تیم ثبت‌نشده` : '';
    if (Object.values(fjDrafts).some(d => !d.queued)) FormGuard.touch('judge'); else FormGuard.reset('judge');
}

// Saved: the draft goes away. Waiting for the connection: it stays on the card, marked as queued.
function settleDraft(teamId, queued) {
    const key = draftKey(teamId), input = document.getElementById('judge_score_' + teamId);
    if (!queued) delete fjDrafts[key];
    else if (input) fjDrafts[key] = { value: input.value, dnf: input.dataset.dnf, crit: (fjDrafts[key] || {}).crit || {}, queued: true };
}

document.getElementById('fjStageTeamsGrid').addEventListener('input', e => {
    const card = e.target.closest('.fj-stage-team-card');
    if (!card) return;
    if (e.target.matches('.fj-stage-num-input')) { e.target.dataset.dnf = String(e.target.value.trim() === '-'); e.target.style.color = ''; }
    noteDraft(card.id.slice('fj_card_'.length));
});

function selectJudgingStage(stageId) {
    currentJudgingStageId = stageId;
    renderStagesJudgingView();
}

let fjStageViewMode = 'normal'; // 'normal' | 'ranked'

function setFjStageViewMode(mode) {
    fjStageViewMode = mode;
    const normBtn = document.getElementById('fjStageNormalViewBtn');
    const rankBtn = document.getElementById('fjStageRankedViewBtn');
    if (normBtn) normBtn.classList.toggle('active', mode === 'normal');
    if (rankBtn) rankBtn.classList.toggle('active', mode === 'ranked');
    renderStagesJudgingView();
}

function renderStagesJudgingView() {
    const pillsContainer = document.getElementById('fjStageSelectorPills');
    const teamsGrid = document.getElementById('fjStageTeamsGrid');
    const badgeEl = document.getElementById('fjActiveStageBadge');
    const countEl = document.getElementById('fjStageJudgedCount');
    if (!pillsContainer || !teamsGrid) return;

    if (!currentStages || currentStages.length === 0) {
        pillsContainer.innerHTML = '<span style="font-size: 14px; opacity: 0.7;">هیچ مرحله‌ای برای مسابقه تعریف نشده است.</span>';
        teamsGrid.innerHTML = `
                <div style="grid-column: 1/-1; text-align: center; padding: 60px 20px; color: var(--text-color); opacity: 0.7;">
                    <i data-lucide="alert-circle" style="width: 48px; height: 48px; margin-bottom: 12px; display: block; margin-inline: auto;"></i>
                    <div style="font-size: 18px; font-weight: bold;">هنوز هیچ مرحله‌ای برای این مسابقه تعریف نشده است</div>
                    <div style="font-size: 14px; margin-top: 6px;">لطفاً با اپراتور یا سرداور مسابقه هماهنگ فرمایید.</div>
                </div>
            `;
        if (badgeEl) badgeEl.innerText = 'بدون مرحله';
        if (countEl) countEl.innerText = '';
        if (typeof refreshIcons === 'function') refreshIcons();
        return;
    }

    // Referees split between stages / teams only see their own share.
    const myStages = window.OPF ? OPF.visibleStages(currentStages) : currentStages;
    const myTeams = window.OPF ? OPF.visibleTeams(currentTeams) : currentTeams;
    if (!currentJudgingStageId || !myStages.some(s => s.id === currentJudgingStageId)) {
        currentJudgingStageId = (myStages[0] || currentStages[0]).id;
    }

    const currentStage = myStages.find(s => s.id === currentJudgingStageId) || myStages[0] || currentStages[0];
    const criteria = getStageCriteria(currentStage);

    if (badgeEl) {
        const multBadge = criteria.multiplier !== 1 ? `<span style="margin-right: 6px; font-size: 13px; background: rgba(99, 102, 241, 0.25); border: 1px solid rgba(99, 102, 241, 0.45); color: var(--tx-indigo); padding: 2px 8px; border-radius: 8px; font-weight: 800;">ضریب: ×${fmtNum(criteria.multiplier, currentNumLang)}</span>` : '';
        badgeEl.innerHTML = `
                <span>${esc(currentStage.name)}</span>
                <span class="stage-unit-chip ${criteria.unit === 'time' ? (criteria.timeOrder === 'asc' ? 'time-speed' : 'time-endurance') : 'points'}" style="margin-right: 6px; font-size: 13px;">
                    <i data-lucide="${criteria.icon}" style="width: 12px; height: 12px;"></i>
                    <span>${criteria.badgeText}</span>
                </span>
                ${multBadge}
            `;
    }

    // Render Stage Selector Pills
    pillsContainer.innerHTML = myStages.map(stage => {
        const isActive = stage.id === currentJudgingStageId;
        const stCrit = getStageCriteria(stage);
        const iconSymbol = stCrit.unit === 'time' ? (stCrit.timeOrder === 'asc' ? '<i data-lucide="zap"></i>' : '<i data-lucide="hourglass"></i>') : '<i data-lucide="target"></i>';
        const multPill = (stage.multiplier && stage.multiplier !== 1) ? `<span style="font-size: 13px; background: rgba(99, 102, 241, 0.35); color: var(--tx-indigo); padding: 1px 5px; border-radius: 4px; margin-right: 4px; font-weight: 800;">×${fmtNum(stage.multiplier, currentNumLang)}</span>` : '';
        return `
                <button type="button" class="fj-stage-pill ${isActive ? 'active' : ''}" onclick="selectJudgingStage('${stage.id}')" title="${stCrit.descText}">
                    <span style="font-size: 13px;">${iconSymbol}</span>
                    <span>${esc(stage.name)}</span>
                    ${multPill}
                </button>
            `;
    }).join('');

    // Count scored teams
    const judgeKey = currentUser ? (currentUser.username || currentUser.id || 'judge') : 'judge';
    const isTime = criteria.unit === 'time' || criteria.unit === 'time_asc' || criteria.unit === 'time_desc';
    const isClosed = !!(currentClosedStages && currentClosedStages[currentJudgingStageId]);

    let scoredCount = 0;
    myTeams.forEach(t => {
        if (t.judgeStageScores && t.judgeStageScores[currentJudgingStageId] && t.judgeStageScores[currentJudgingStageId][judgeKey]) {
            scoredCount++;
        }
    });

    let tieredBannerHtml = '';
    if (currentCampType === 'tiered') {
        const isOpOrHead = currentUser && (currentUser.role === 'operator' || currentUser.role === 'head_referee');
        const ladder = currentTieredPointsLadder || [500, 400, 300, 200, 100];
        const stageMultiplier = criteria.multiplier || 1;
        const scaledLadder = ladder.map(x => Math.round(x * stageMultiplier));
        const tieredRes = currentStageTieredResults && currentStageTieredResults[currentJudgingStageId];

        if (isClosed) {
            const closedMultiplier = (tieredRes && tieredRes.multiplier !== undefined) ? tieredRes.multiplier : stageMultiplier;
            const effectiveClosedLadder = ladder.map(x => Math.round(x * closedMultiplier));
            tieredBannerHtml = `
                    <div style="grid-column: 1/-1; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 12px; padding: 12px 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 8px;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span style="background: var(--success-color); color: #fff; padding: 3px 9px; border-radius: 8px; font-size: 13px; font-weight: 800;"><i data-lucide="lock"></i> بسته شده</span>
                            <span style="font-weight: 700; color: var(--text-color); font-size: 14px;">این مرحله بسته شده و امتیازات پلکانی با ضریب ${faN(closedMultiplier)} (${effectiveClosedLadder.map(faN).join('، ')}) در جدول ثبت شده‌اند.</span>
                        </div>
                        ${isOpOrHead ? `<button type="button" onclick="closeTieredStage('${currentJudgingStageId}', true)" class="icon-btn" style="padding: 5px 12px; font-size: 13px; background: rgba(239,68,68,0.15); color: #ef4444; border-color: rgba(239,68,68,0.35); border-radius: 8px; cursor: pointer;"><i data-lucide="unlock" style="width: 13px; height: 13px;"></i> بازگشایی مرحله</button>` : ''}
                    </div>
                `;
        } else {
            tieredBannerHtml = `
                    <div style="grid-column: 1/-1; background: rgba(59, 130, 246, 0.12); border: 1px solid rgba(59, 130, 246, 0.35); border-radius: 12px; padding: 12px 18px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 8px;">
                        <div>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <span style="background: #f59e0b; color: #fff; padding: 3px 9px; border-radius: 8px; font-size: 13px; font-weight: 800;"><i data-lucide="hourglass"></i> مسابقه پلکانی</span>
                                <strong style="font-size: 14px; color: var(--tx-blue);">امتیازات در جدول اصلی اعمال نمی‌شود تا اپراتور مرحله را ببندد</strong>
                            </div>
                            <div style="font-size: 13px; opacity: 0.85; margin-top: 4px;">
                                ${isTime ? '<i data-lucide="zap"></i> قانون ۱: در آیتم‌های زمانی ثبت زمان توسط یکی از داوران کافی است. در صورت عدم اتمام مرحله، دکمه «عدم اتمام» را بزنید (قانون ۳ - امتیاز ۰).' : 'امتیازات تمام داوران پس از تکمیل جمع شده و طبق جدول پلکانی به تیم‌ها تعلق می‌گیرد.'}
                                <div style="margin-top: 5px; color: var(--tx-blue); font-weight: 700;">
                                    چینش پلکانی: ${ladder.map(faN).join('، ')} امتیاز ${stageMultiplier !== 1 ? `⟵ با احتساب ضریب ${faN(stageMultiplier)}: <span style="color: var(--tx-sky);">${scaledLadder.map(faN).join('، ')} امتیاز</span>` : ''}
                                </div>
                            </div>
                        </div>
                        ${isOpOrHead ? `<button type="button" onclick="closeTieredStage('${currentJudgingStageId}', false)" class="icon-btn" style="background: var(--primary); color: #fff; padding: 8px 16px; border-radius: 8px; font-weight: 800; font-size: 14px; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;"><i data-lucide="calculator" style="width: 15px; height: 15px;"></i> بستن مرحله و محاسبه امتیازات</button>` : ''}
                    </div>
                `;
        }
    }

    if (countEl) countEl.innerText = `ثبت‌شده توسط شما: ${fmtNum(scoredCount, currentNumLang)} از ${fmtNum(myTeams.length, currentNumLang)} تیم، ${criteria.descText}`;

    // Prepare display list based on view mode (normal vs ranked)
    let displayTeams = [];
    if (fjStageViewMode === 'ranked') {
        displayTeams = getRankedTeamsForStage(myTeams, currentStage);
    } else {
        displayTeams = myTeams.map(t => {
            const dnf = isTeamStageDnf(t, currentStage.id);
            return {
                team: t,
                val: getTeamStageValue(t, currentStage.id, isTime),
                hasRecord: hasTeamStageRecord(t, currentStage.id) && !dnf,
                isDnf: dnf,
                rank: null
            };
        });
    }

    // Render Teams Cards
    const cardsHtml = displayTeams.map(item => {
        const team = item.team;
        const jMap = (team.judgeStageScores && team.judgeStageScores[currentJudgingStageId]) ? team.judgeStageScores[currentJudgingStageId] : {};
        const judgeEntry = jMap[judgeKey] || null;
        const isEntryDnf = judgeEntry ? (judgeEntry.dnf || judgeEntry.score === '-' || judgeEntry.score === 'dnf') : false;
        const currentScore = judgeEntry ? (isEntryDnf ? '-' : (parseFloat(judgeEntry.score) || 0)) : ''; // empty = not scored yet
        const isScored = !!judgeEntry;
        const waiting = (fjDrafts[draftKey(team.id)] || {}).queued;
        if (waiting && judgeEntry && String(currentScore) === fjDrafts[draftKey(team.id)].value) delete fjDrafts[draftKey(team.id)];

        // قانون ۱: برای مراحل زمانی، نمایش ثبت اولین داور
        let otherJudgesNotice = '';
        if (isTime) {
            const otherEntries = sortedJudgeEntries(team, currentJudgingStageId).filter(j => j.judgeKey !== judgeKey);
            if (otherEntries.length > 0) {
                const firstOther = otherEntries[0];
                const isOtherDnf = firstOther.dnf || firstOther.score === '-';
                otherJudgesNotice = `
                        <div style="font-size: 13px; opacity: 0.9; margin-top: 5px; background: rgba(59,130,246,0.12); border-radius: 8px; padding: 4px 8px; display: flex; align-items: center; gap: 4px;">
                            <i data-lucide="check" style="width: 12px; height: 12px; color: var(--tx-blue);"></i>
                            <span>ثبت‌شده توسط ${esc(firstOther.judgeName || 'داور دیگر')}: <strong>${isOtherDnf ? 'عدم اتمام (-)' : `${esc(faN(firstOther.score))} ${criteria.unitLabel}`}</strong></span>
                        </div>
                    `;
            }
        }

        let badgeHtml = '';
        const awaiting = judgeEntry && judgeEntry.pending;
        if (awaiting && !waiting) {
            badgeHtml = `<span class="fj-stage-badge pending" id="stage_badge_${team.id}"><i data-lucide="hourglass" style="width: 13px; height: 13px;"></i> منتظر تأیید: ${isEntryDnf ? '−' : esc(faN(currentScore))}</span>`;
        } else if (fjDrafts[draftKey(team.id)] && waiting) {
            badgeHtml = `<span class="fj-stage-badge pending" id="stage_badge_${team.id}"><i data-lucide="hourglass" style="width: 13px; height: 13px;"></i> در صف ارسال</span>`;
        } else if (isScored) {
            if (isEntryDnf) {
                badgeHtml = `<span class="fj-stage-badge dnf" id="stage_badge_${team.id}" style="background: rgba(239, 68, 68, 0.2); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.4);"><i data-lucide="x-circle" style="width: 13px; height: 13px;"></i> پایان‌نیافته (-)</span>`;
            } else {
                badgeHtml = `<span class="fj-stage-badge scored" id="stage_badge_${team.id}"><i data-lucide="check-circle" style="width: 13px; height: 13px;"></i> ثبت شد: ${esc(faN(currentScore))} ${criteria.unitLabel}</span>`;
            }
        } else {
            badgeHtml = `<span class="fj-stage-badge pending" id="stage_badge_${team.id}"><i data-lucide="clock" style="width: 13px; height: 13px;"></i> ثبت نشده</span>`;
        }

        const rankBadgeHtml = (fjStageViewMode === 'ranked') ? getRankBadgeHtml(item.rank, item.isDnf) : '';

        // قانون ۳: دکمه - در کنترل‌های زمان
        const dnfButtonHtml = isTime ? `
                <button type="button" class="fj-stepper-btn dnf-minus-btn ${isEntryDnf ? 'dnf-active' : ''}" onclick="toggleJudgeDnf('${team.id}')" title="تیم مرحله را به پایان نرسانده (امتیاز ۰)">عدم اتمام</button>
            ` : '';

        return `
                <div class="fj-stage-team-card" id="fj_card_${team.id}" style="--team-color: ${safeColor(team.color, '#3b82f6')};">
                    <div class="fj-stage-team-card-header">
                        <div class="fj-stage-team-title-row">
                            ${rankBadgeHtml}
                            <div class="fj-stage-color-dot" style="background: ${safeColor(team.color, '#3b82f6')};"></div>
                            <h4 class="fj-stage-team-name">${esc(team.name)}</h4>
                        </div>
                        ${badgeHtml}
                    </div>

                    ${otherJudgesNotice}
                    ${window.OPF ? OPF.criteriaControlsHtml(team, currentStage, judgeEntry) : ''}

                    <div class="fj-stage-score-controls" style="margin-top: 10px;">
                        ${dnfButtonHtml}
                        ${isTime ? '' : [-10, -5, -1].map(n => `<button type="button" class="fj-stepper-btn minus" onclick="adjustJudgeStageScore('${team.id}', ${n})">−${fmtNum(-n, currentNumLang)}</button>`).join('')}
                        <input type="text" id="judge_score_${team.id}" ${window.OPF && OPF.criteriaFor(currentStage) ? 'readonly title="جمع وزنی معیارها"' : ''} class="fj-stage-num-input" value="${isEntryDnf ? '-' : esc(currentScore)}" data-saved="${isEntryDnf ? '-' : esc(currentScore)}" data-dnf="${isEntryDnf ? 'true' : 'false'}" style="color: ${isEntryDnf ? '#ef4444' : 'inherit'};" placeholder="—" inputmode="${isTime ? 'text' : 'decimal'}" aria-label="${esc(team.name)} (${criteria.unitLabel})">
                        ${isTime ? '' : [1, 5, 10].map(n => `<button type="button" class="fj-stepper-btn plus" onclick="adjustJudgeStageScore('${team.id}', ${n})">+${fmtNum(n, currentNumLang)}</button>`).join('')}
                    </div>
                    ${isTime ? `
                    <div class="fj-stopwatch" id="sw_box_${team.id}">
                        <button type="button" class="fj-sw-btn" id="sw_toggle_${team.id}" onclick="toggleStopwatch('${team.id}')"><i data-lucide="play"></i> شروع کرنومتر</button>
                        <span class="fj-sw-time" id="sw_time_${team.id}" dir="ltr">${formatSeconds(stopwatchElapsed(team.id))}</span>
                        <button type="button" class="fj-sw-btn" onclick="resetStopwatch('${team.id}')" title="صفر کردن کرنومتر"><i data-lucide="rotate-ccw"></i></button>
                    </div>` : ''}

                    <div class="fj-card-footer">
                        <button type="button" class="fj-stage-quick-save-btn" onclick="saveSingleTeamStageScore('${team.id}')">
                            <i data-lucide="check" style="width: 14px; height: 14px;"></i>
                            <span>ثبت برای این تیم</span>
                        </button>
                    </div>
                </div>
            `;
    }).join('');

    teamsGrid.innerHTML = tieredBannerHtml + (isTime ? '<p class="fj-time-hint">زمان را به ثانیه (مثلاً ۸۳٫۵) یا دقیقه:ثانیه (مثلاً ۱:۲۳٫۵) بنویسید؛ یا با کرنومتر بگیرید: با زدن «توقف»، زمان در کادر همان تیم نوشته می‌شود.</p>' : '') + (isRankedTimeStage(currentStage) ? `<p class="fj-time-hint"><b>امتیاز از روی رتبه زمان:</b> ${rankPointsText(currentStage)}</p>` : '') + cardsHtml;
    document.getElementById('fjSaveBar').hidden = isClosed;
    if (isClosed) teamsGrid.querySelectorAll('.fj-stage-team-card input, .fj-stage-team-card button').forEach(el => { el.disabled = true; });
    restoreDrafts();

    if (typeof refreshIcons === 'function') refreshIcons();
}

function toggleJudgeDnf(teamId) {
    if (isLocked) {
        showFloatingError("مسابقه قفل است.");
        return;
    }
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    const isCurrentlyDnf = input.value === '-' || input.dataset.dnf === 'true';
    if (isCurrentlyDnf) {
        // Back to "not finished yet": the referee writes the real time; nothing is recorded until then.
        input.value = '';
        input.dataset.dnf = 'false';
        input.style.color = 'inherit';
        noteDraft(teamId);
        input.focus();
        return;
    } else {
        input.value = '-';
        input.dataset.dnf = 'true';
        input.style.color = '#ef4444';
    }
    saveSingleTeamStageScore(teamId);
}

// One stopwatch per stage and team (keeps running while another stage or team is open).
const stopwatches = {};

function stopwatchElapsed(teamId) {
    const sw = stopwatches[draftKey(teamId)];
    if (!sw) return 0;
    return (sw.acc + (sw.startedAt ? Date.now() - sw.startedAt : 0)) / 1000;
}

function renderStopwatch(teamId) {
    const sw = stopwatches[draftKey(teamId)];
    const t = document.getElementById('sw_time_' + teamId);
    const b = document.getElementById('sw_toggle_' + teamId);
    if (t) t.textContent = formatSeconds(stopwatchElapsed(teamId).toFixed(1));
    if (b) {
        const label = sw && sw.startedAt ? 'توقف' : (sw && sw.acc ? 'ادامه' : 'شروع کرنومتر');
        if (b.dataset.label !== label) { b.dataset.label = label; b.innerHTML = `<i data-lucide="${label === 'توقف' ? 'pause' : 'play'}"></i> ${label}`; refreshIcons(); }
        b.classList.toggle('running', !!(sw && sw.startedAt));
    }
}

setInterval(() => { currentTeams.forEach(t => { const sw = stopwatches[draftKey(t.id)]; if (sw && sw.startedAt) renderStopwatch(t.id); }); }, 100);

// The phone must not go to sleep while a time is being taken.
let judgeWakeLock = null;
function keepAwake() {
    const running = RefDesk.awake || Object.values(stopwatches).some(s => s.startedAt);
    if (running && !judgeWakeLock && navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { judgeWakeLock = l; l.addEventListener('release', () => { judgeWakeLock = null; }); }, () => {});
    else if (!running && judgeWakeLock) judgeWakeLock.release();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });

function toggleStopwatch(teamId) {
    const key = draftKey(teamId);
    const sw = stopwatches[key] || (stopwatches[key] = { acc: 0, startedAt: null });
    if (sw.startedAt) { sw.acc += Date.now() - sw.startedAt; sw.startedAt = null; useStopwatch(teamId, true); }
    else sw.startedAt = Date.now();
    renderStopwatch(teamId);
    keepAwake();
}

async function resetStopwatch(teamId) {
    const sw = stopwatches[draftKey(teamId)];
    if (sw && sw.startedAt && !await uiConfirm('کرنومتر در حال کار است. صفر شود؟', { ok: 'صفر کردن', danger: true })) return;
    stopwatches[draftKey(teamId)] = { acc: 0, startedAt: null };
    renderStopwatch(teamId);
    keepAwake();
}

function useStopwatch(teamId, silent) {
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    const secs = Math.round(stopwatchElapsed(teamId) * 100) / 100;
    if (!secs) { if (!silent) showFloatingError('کرنومتر هنوز زمانی ثبت نکرده است.'); return; }
    input.value = formatSeconds(secs);
    input.dataset.dnf = 'false';
    input.style.color = 'inherit';
    noteDraft(teamId);
}

function adjustJudgeStageScore(teamId, delta) {
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    if (input.value === '-' || input.dataset.dnf === 'true') {
        input.value = '0';
        input.dataset.dnf = 'false';
        input.style.color = 'inherit';
    }
    let cur = parseScoreInput(input.value) || 0;
    input.value = Math.max(0, Math.round((cur + delta) * 100) / 100);
    noteDraft(teamId);
    input.style.borderColor = delta > 0 ? 'var(--success-color)' : 'var(--danger-color)';
    setTimeout(() => { input.style.borderColor = ''; }, 300);
}

// A manager fixed the value of these teams by hand: the referee's score is kept but does not change the result.
function warnOverridden(res) {
    if (!res.overridden || !res.overridden.length) return false;
    showFloatingError(`نمره شما ذخیره شد ولی در نتیجه اثر ندارد، چون سرداور یا اپراتور نمره این تیم‌ها را دستی اصلاح کرده است: ${res.overridden.join('، ')}`);
    return true;
}

// The list again from the server's answer (or, without a connection, with the queued values marked).
function afterStageSave(res) {
    if (res.teams) { currentTeams = res.teams; ensureLogsFormat(currentTeams); }
    renderStagesJudgingView();
}

function saveSingleTeamStageScore(teamId) {
    if (isLocked) {
        showFloatingError("مسابقه قفل است.");
        return;
    }
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    const rawVal = input.value.trim();
    const isDnf = rawVal === '-' || rawVal.toLowerCase() === 'dnf' || input.dataset.dnf === 'true';
    const parsed = parseScoreInput(rawVal);
    const breakdown = window.OPF ? OPF.breakdownFor(teamId) : null;
    if (!isDnf && isNaN(parsed) && !breakdown) {
        showFloatingError(rawVal === '' ? 'ابتدا مقدار را بنویسید (برای امتیاز صفر، عدد ۰ را بنویسید).' : 'مقدار واردشده معتبر نیست. نمونه: ۸۳٫۵ یا ۱:۲۳٫۵');
        return;
    }
    const val = isDnf ? '-' : parsed;

    OfflineQueue.send(`/api/judge_stage_score?id=${campId}`, {
        stageId: currentJudgingStageId,
        singleScore: { teamId, score: isNaN(val) && !isDnf ? undefined : val, dnf: isDnf, breakdown }
    }, 'نمره مرحله')
    .then(res => {
        if (res.success) {
            if (warnOverridden(res)) { /* told */ }
            else if (res.waiting) window.showToast('نمره ثبت شد و منتظر تأیید سرداور است.', 'success');
            else if (window.showToast) window.showToast(res.queued ? "اینترنت قطع است؛ نمره در صف ارسال قرار گرفت." : (isDnf ? "ثبت عدم اتمام مرحله (-)" : "امتیاز با موفقیت ثبت شد"), res.queued ? "error" : "success");
            settleDraft(teamId, res.queued);
            afterStageSave(res);
        }
    })
    .catch(e => showFloatingError("خطا در ثبت امتیاز: " + e.message));
}

function saveAllStagesScores() {
    if (isLocked) {
        showFloatingError("مسابقه قفل است.");
        return;
    }
    const scores = {};
    const breakdown = {};
    let invalid = null, filled = 0;
    const sent = [];
    currentTeams.forEach(t => {
        const inp = document.getElementById('judge_score_' + t.id);
        if (inp) {
            const rawVal = inp.value.trim();
            const isDnf = rawVal === '-' || rawVal.toLowerCase() === 'dnf' || inp.dataset.dnf === 'true';
            const bd = window.OPF ? OPF.breakdownFor(t.id) : null;
            if (bd && !isDnf) { breakdown[t.id] = bd; filled++; sent.push(t.id); return; }
            if (!isDnf && rawVal === '') return; // not scored: left out, never sent as a zero
            const val = isDnf ? '-' : parseScoreInput(rawVal);
            if (!isDnf && isNaN(val)) { invalid = invalid || inp; return; }
            scores[t.id] = val;
            sent.push(t.id);
            filled++;
        }
    });
    if (invalid || !filled) {
        showFloatingError(invalid ? 'مقدار واردشده معتبر نیست. نمونه: ۸۳٫۵ یا ۱:۲۳٫۵' : 'هنوز برای هیچ تیمی مقداری ننوشته‌اید.');
        if (invalid) invalid.focus();
        return;
    }

    const btn = document.getElementById('fjSaveAllStagesBtn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = 'در حال ثبت...';
    }

    OfflineQueue.send(`/api/judge_stage_score?id=${campId}`, {
        stageId: currentJudgingStageId,
        scores: scores,
        breakdown
    }, 'نمرات مرحله')
    .then(res => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="check-check" style="width: 16px; height: 16px;"></i><span>ثبت همه تیم‌ها</span>';
        }
        if (res.success) {
            if (warnOverridden(res)) { /* told */ }
            else if (res.waiting) window.showToast('نمره‌ها ثبت شدند و منتظر تأیید سرداور هستند.', 'success');
            else if (window.showToast) window.showToast(res.queued ? "اینترنت قطع است؛ نمرات در صف ارسال قرار گرفتند." : "تمام امتیازات مرحله با موفقیت ثبت شدند", res.queued ? "error" : "success");
            sent.forEach(id => settleDraft(id, res.queued));
            afterStageSave(res);
        }
    })
    .catch(e => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="check-check" style="width: 16px; height: 16px;"></i><span>ثبت همه تیم‌ها</span>';
        }
        showFloatingError("خطا در ثبت امتیازات: " + e.message);
    });
}
