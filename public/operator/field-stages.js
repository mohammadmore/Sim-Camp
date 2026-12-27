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
                                ${isTime ? '<i data-lucide="zap"></i> قانون ۱: در آیتم‌های زمانی ثبت زمان توسط یکی از داوران کافی است. در صورت عدم اتمام مرحله، دکمه «-» را بزنید (قانون ۳ - امتیاز ۰).' : 'امتیازات تمام داوران پس از تکمیل جمع شده و طبق جدول پلکانی به تیم‌ها تعلق می‌گیرد.'}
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
        if (isScored) {
            if (isEntryDnf) {
                badgeHtml = `<span class="fj-stage-badge dnf" id="stage_badge_${team.id}" style="background: rgba(239, 68, 68, 0.2); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.4);"><i data-lucide="x-circle" style="width: 13px; height: 13px;"></i> پایان‌نیافته (-)</span>`;
            } else {
                badgeHtml = `<span class="fj-stage-badge scored" id="stage_badge_${team.id}"><i data-lucide="check-circle" style="width: 13px; height: 13px;"></i> سهم شما: ${esc(faN(currentScore))} ${criteria.unitLabel}</span>`;
            }
        } else {
            badgeHtml = `<span class="fj-stage-badge pending" id="stage_badge_${team.id}"><i data-lucide="clock" style="width: 13px; height: 13px;"></i> در انتظار ثبت سهم (${criteria.unitLabel})</span>`;
        }

        const rankBadgeHtml = (fjStageViewMode === 'ranked') ? getRankBadgeHtml(item.rank, item.isDnf) : '';

        // قانون ۳: دکمه - در کنترل‌های زمان
        const dnfButtonHtml = isTime ? `
                <button type="button" class="fj-stepper-btn dnf-minus-btn ${isEntryDnf ? 'dnf-active' : ''}" onclick="toggleJudgeDnf('${team.id}')" title="تیم مرحله را به پایان نرسانده (DNF - امتیاز ۰)">-</button>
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
                        <button type="button" class="fj-stepper-btn minus" onclick="adjustJudgeStageScore('${team.id}', -10)">-۱۰</button>
                        <button type="button" class="fj-stepper-btn minus" onclick="adjustJudgeStageScore('${team.id}', -5)">-۵</button>
                        <button type="button" class="fj-stepper-btn minus" onclick="adjustJudgeStageScore('${team.id}', -1)">-۱</button>
                        <input type="text" id="judge_score_${team.id}" ${window.OPF && OPF.criteriaFor(currentStage) ? 'readonly title="جمع وزنی معیارها"' : ''} class="fj-stage-num-input" value="${isEntryDnf ? '-' : esc(currentScore)}" data-dnf="${isEntryDnf ? 'true' : 'false'}" style="color: ${isEntryDnf ? '#ef4444' : 'inherit'};" placeholder="—" inputmode="${isTime ? 'text' : 'decimal'}" aria-label="${esc(team.name)} (${criteria.unitLabel})">
                        <button type="button" class="fj-stepper-btn plus" onclick="adjustJudgeStageScore('${team.id}', 1)">+۱</button>
                        <button type="button" class="fj-stepper-btn plus" onclick="adjustJudgeStageScore('${team.id}', 5)">+۵</button>
                        <button type="button" class="fj-stepper-btn plus" onclick="adjustJudgeStageScore('${team.id}', 10)">+۱۰</button>
                    </div>
                    ${isTime ? `
                    <div class="fj-stopwatch" id="sw_box_${team.id}">
                        <button type="button" class="fj-sw-btn" id="sw_toggle_${team.id}" onclick="toggleStopwatch('${team.id}')">▶ شروع کرنومتر</button>
                        <span class="fj-sw-time" id="sw_time_${team.id}" dir="ltr">${formatSeconds(stopwatchElapsed(team.id))}</span>
                        <button type="button" class="fj-sw-btn" onclick="resetStopwatch('${team.id}')" title="صفر کردن کرنومتر">↺</button>
                        <button type="button" class="fj-sw-btn fj-sw-use" onclick="useStopwatch('${team.id}')">قرار دادن زمان</button>
                    </div>
                    <div class="fj-time-hint">زمان را به ثانیه (مثلاً ۸۳٫۵) یا دقیقه:ثانیه (مثلاً ۱:۲۳٫۵) وارد کنید.</div>` : ''}

                    <div class="fj-card-footer">
                        <span style="font-size: 13px; opacity: 0.7;">سهم ${criteria.unitLabel} شما در این مرحله</span>
                        <button type="button" class="fj-stage-quick-save-btn" onclick="saveSingleTeamStageScore('${team.id}')">
                            <i data-lucide="check" style="width: 14px; height: 14px;"></i>
                            <span>ثبت برای این تیم</span>
                        </button>
                    </div>
                </div>
            `;
    }).join('');

    teamsGrid.innerHTML = tieredBannerHtml + cardsHtml;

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
        input.focus();
        return;
    } else {
        input.value = '-';
        input.dataset.dnf = 'true';
        input.style.color = '#ef4444';
    }
    saveSingleTeamStageScore(teamId);
}

// Per-team stopwatch for time stages (keeps running while the list re-renders).
const stopwatches = {};

function stopwatchElapsed(teamId) {
    const sw = stopwatches[teamId];
    if (!sw) return 0;
    return (sw.acc + (sw.startedAt ? Date.now() - sw.startedAt : 0)) / 1000;
}

function renderStopwatch(teamId) {
    const sw = stopwatches[teamId];
    const t = document.getElementById('sw_time_' + teamId);
    const b = document.getElementById('sw_toggle_' + teamId);
    if (t) t.textContent = formatSeconds(stopwatchElapsed(teamId).toFixed(1));
    if (b) {
        b.textContent = sw && sw.startedAt ? 'توقف' : (sw && sw.acc ? '▶ ادامه' : '▶ شروع کرنومتر');
        b.classList.toggle('running', !!(sw && sw.startedAt));
    }
}

setInterval(() => { Object.keys(stopwatches).forEach(id => { if (stopwatches[id].startedAt) renderStopwatch(id); }); }, 100);

function toggleStopwatch(teamId) {
    const sw = stopwatches[teamId] || (stopwatches[teamId] = { acc: 0, startedAt: null });
    if (sw.startedAt) { sw.acc += Date.now() - sw.startedAt; sw.startedAt = null; useStopwatch(teamId, true); }
    else sw.startedAt = Date.now();
    renderStopwatch(teamId);
}

function resetStopwatch(teamId) {
    stopwatches[teamId] = { acc: 0, startedAt: null };
    renderStopwatch(teamId);
}

function useStopwatch(teamId, silent) {
    const input = document.getElementById('judge_score_' + teamId);
    if (!input) return;
    const secs = Math.round(stopwatchElapsed(teamId) * 100) / 100;
    if (!secs) { if (!silent) showFloatingError('کرنومتر هنوز زمانی ثبت نکرده است.'); return; }
    input.value = formatSeconds(secs);
    input.dataset.dnf = 'false';
    input.style.color = 'inherit';
    if (!silent && window.showToast) showToast('زمان کرنومتر در کادر قرار گرفت؛ برای ثبت، «ثبت برای این تیم» را بزنید.', 'success');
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
    input.style.borderColor = delta > 0 ? 'var(--success-color)' : 'var(--danger-color)';
    setTimeout(() => { input.style.borderColor = ''; }, 300);
}

// A manager fixed the value of these teams by hand: the referee's score is kept but does not change the result.
function warnOverridden(res) {
    if (!res.overridden || !res.overridden.length) return false;
    showFloatingError(`نمره شما ذخیره شد ولی در نتیجه اثر ندارد، چون سرداور یا اپراتور نمره این تیم‌ها را دستی اصلاح کرده است: ${res.overridden.join('، ')}`);
    return true;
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
            else if (window.showToast) window.showToast(res.queued ? "اینترنت قطع است؛ نمره در صف ارسال قرار گرفت." : (isDnf ? "ثبت عدم اتمام مرحله (-)" : "امتیاز با موفقیت ثبت شد"), res.queued ? "error" : "success");
            const badge = document.getElementById('stage_badge_' + teamId);
            if (badge) {
                if (isDnf) {
                    badge.className = 'fj-stage-badge dnf';
                    badge.style.background = 'rgba(239, 68, 68, 0.2)';
                    badge.style.color = '#ef4444';
                    badge.style.border = '1px solid rgba(239, 68, 68, 0.4)';
                    badge.innerHTML = `<i data-lucide="x-circle" style="width: 13px; height: 13px;"></i> پایان‌نیافته (-)`;
                } else {
                    badge.className = 'fj-stage-badge scored';
                    badge.style.background = '';
                    badge.style.color = '';
                    badge.style.border = '';
                    badge.innerHTML = `<i data-lucide="check-circle" style="width: 13px; height: 13px;"></i> ثبت شده: ${esc(faN(val))}`;
                }
                if (typeof refreshIcons === 'function') refreshIcons();
            }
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
    currentTeams.forEach(t => {
        const inp = document.getElementById('judge_score_' + t.id);
        if (inp) {
            const rawVal = inp.value.trim();
            const isDnf = rawVal === '-' || rawVal.toLowerCase() === 'dnf' || inp.dataset.dnf === 'true';
            const bd = window.OPF ? OPF.breakdownFor(t.id) : null;
            if (bd && !isDnf) { breakdown[t.id] = bd; filled++; return; }
            if (!isDnf && rawVal === '') return; // not scored: left out, never sent as a zero
            const val = isDnf ? '-' : parseScoreInput(rawVal);
            if (!isDnf && isNaN(val)) { invalid = invalid || inp; return; }
            scores[t.id] = val;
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
            btn.innerHTML = '<i data-lucide="check-check" style="width: 16px; height: 16px;"></i><span>ثبت نهایی امتیازات این مرحله</span>';
        }
        if (res.success) {
            if (warnOverridden(res)) { /* told */ }
            else if (window.showToast) window.showToast(res.queued ? "اینترنت قطع است؛ نمرات در صف ارسال قرار گرفتند." : "تمام امتیازات مرحله با موفقیت ثبت شدند", res.queued ? "error" : "success");
            if (!res.queued) renderStagesJudgingView();
        }
    })
    .catch(e => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="check-check" style="width: 16px; height: 16px;"></i><span>ثبت نهایی امتیازات این مرحله</span>';
        }
        showFloatingError("خطا در ثبت امتیازات: " + e.message);
    });
}
