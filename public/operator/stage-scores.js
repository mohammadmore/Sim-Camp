// Stage window of the operator: judges' shares, manual corrections, closing tiered stages.

let scoreModalViewMode = 'normal'; // 'normal' | 'ranked'
let currentScoreModalStageId = null;

function setScoreModalViewMode(mode) {
    scoreModalViewMode = mode;
    const normalBtn = document.getElementById('scoreViewNormalBtn');
    const rankedBtn = document.getElementById('scoreViewRankedBtn');
    if (normalBtn) normalBtn.classList.toggle('active', mode === 'normal');
    if (rankedBtn) rankedBtn.classList.toggle('active', mode === 'ranked');
    if (currentScoreModalStageId) {
        renderScoreModalTeams(currentScoreModalStageId);
    }
}

function openScoreModal(stageId) {
    const stage = currentStages.find(s => s.id === stageId);
    if(!stage) return;
    currentScoreModalStageId = stageId;
    document.getElementById('currentStageId').value = stage.id;
    
    const criteria = getStageCriteria(stage);
    document.getElementById('scoreStageTitle').innerText = 'ارزیابی و ثبت مرحله: ' + stage.name;
    const subTitle = document.getElementById('scoreStageSubtitle');
    if (subTitle) subTitle.innerText = `نمایش سهم ثبت‌شده هر داور و مجموع کل سهم داوران (${criteria.badgeText})`;

    const notice = document.getElementById('scoreStageCriteriaNotice');
    if (notice) {
        notice.style.display = 'flex';
        notice.innerHTML = `
                    <span class="stage-unit-chip ${criteria.unit === 'time' ? (criteria.timeOrder === 'asc' ? 'time-speed' : 'time-endurance') : 'points'}">
                        <i data-lucide="${criteria.icon}" style="width: 14px; height: 14px;"></i>
                        <span>${criteria.badgeText}</span>
                    </span>
                    <span style="opacity: 0.9; font-weight: 600;">${criteria.descText}</span>
                `;
    }

    renderScoreModalTeams(stageId);
    // A locked camp or a closed stage can still be read.
    document.querySelector('#scoreModal .btn-wide').style.display = isLocked ? 'none' : '';
    document.getElementById('scoreModal').style.display = 'flex';
    FormGuard.reset('score');
}

function toggleModalTeamDnf(teamId) {
    const input = document.getElementById(`score_${teamId}`);
    const btn = document.getElementById(`dnf_btn_${teamId}`);
    if (!input) return;
    FormGuard.touch('score');
    const isCurrentlyDnf = input.value === '-' || input.dataset.dnf === 'true';
    if (isCurrentlyDnf) {
        // Empty, not zero: a time of 0 would be the best time of a speed stage.
        input.value = '';
        input.dataset.dnf = 'false';
        input.focus();
        if (btn) btn.classList.remove('dnf-active');
    } else {
        input.value = '-';
        input.dataset.dnf = 'true';
        if (btn) btn.classList.add('dnf-active');
    }
}

function updateModalTieredPreview(stageId) {
    const stage = currentStages.find(s => s.id === stageId);
    if (!stage) return;
    const multInput = document.getElementById('modalStageMultiplierInput');
    const mult = multInput ? (parseFloat(multInput.value) || 1) : 1;
    const ladder = currentTieredPointsLadder || [500, 400, 300, 200, 100];
    const scaledLadder = ladder.map(x => Math.round(x * mult));
    const prevMult = document.getElementById('previewMultVal');
    const prevLadder = document.getElementById('previewScaledLadder');
    if (prevMult) prevMult.innerText = faN(mult);
    if (prevLadder) prevLadder.innerText = scaledLadder.map(faN).join('، ') + ' امتیاز';
}

async function closeTieredStage(stageId, reopen = false) {
    if (isLocked) return uiAlert("مسابقه قفل است.");
    const actionText = reopen ? "بازگشایی مرحله و حذف امتیازات پلکانی" : "بستن مرحله و محاسبه امتیازات پلکانی بر اساس رتبه";
    if (!await uiConfirm(`آیا از ${actionText} برای این مرحله اطمینان دارید؟`)) return;

    const btn = document.getElementById('btnCloseTieredStage');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader" style="width: 16px; height: 16px;"></i> در حال انجام محاسبات...';
    }

    const multInput = document.getElementById('modalStageMultiplierInput');
    const customMult = multInput ? (parseFloat(multInput.value) || 1) : undefined;

    fetch('/api/stage/close_tiered', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: campId,
            stageId: stageId,
            reopen: !!reopen,
            customLadder: currentTieredPointsLadder,
            customMultiplier: customMult
        })
    })
    .then(jsonOrThrow)
    .then(res => {
        if (res.success) {
            if (res.teams) {
                currentTeams = res.teams;
                ensureLogsFormat(currentTeams);
            }
            if (res.stages) {
                currentStages = res.stages;
            } else if (res.multiplier) {
                const st = currentStages.find(s => s.id === stageId);
                if (st) st.multiplier = res.multiplier;
            }
            if (res.closedStages) currentClosedStages = res.closedStages;
            if (res.reopened) {
                if (currentClosedStages) delete currentClosedStages[stageId];
                if (currentStageTieredResults) delete currentStageTieredResults[stageId];
            } else if (res.results) {
                if (!currentStageTieredResults) currentStageTieredResults = {};
                currentStageTieredResults[stageId] = {
                    closedAt: Date.now(),
                    ladder: res.ladder,
                    multiplier: res.multiplier || (customMult || 1),
                    results: res.results
                };
            }
            if (window.showToast) {
                window.showToast(reopen ? "مرحله با موفقیت بازگشایی شد." : "مرحله با موفقیت بسته شد و امتیازات پلکانی با احتساب ضریب در جدول اعمال گردید.", "success");
            }
            renderPreviewBoard();
            renderStagesButtons();
            renderScoreModalTeams(stageId);
            if (typeof renderStagesJudgingView === 'function') renderStagesJudgingView();
        } else {
            uiAlert(res.error || "خطا در عملیات بستن یا بازگشایی مرحله");
            if (btn) btn.disabled = false;
        }
    })
    .catch(err => {
        uiAlert("خطا در ارتباط با سرور: " + (err.message || err));
        if (btn) btn.disabled = false;
    });
}

function renderScoreModalTeams(stageId) {
    const stage = currentStages.find(s => s.id === stageId);
    if(!stage) return;
    const criteria = getStageCriteria(stage);
    const isTime = criteria.unit === 'time' || criteria.unit === 'time_asc' || criteria.unit === 'time_desc';
    const isClosed = !!(currentClosedStages && currentClosedStages[stageId]);
    const list = document.getElementById('scoreTeamsList');
    const tieredCard = document.getElementById('scoreStageTieredCard');
    // Values typed but not saved yet stay when the list is drawn again (other view, a judge's score removed).
    const typed = {};
    if (list.dataset.stage === stageId && document.getElementById('scoreModal').style.display === 'flex') list.querySelectorAll('.stage-input').forEach(i => {
        if (i.value !== i.dataset.orig) typed[i.id] = { value: i.value, dnf: i.dataset.dnf };
    });
    list.dataset.stage = stageId;
    list.innerHTML = '';

    // Handle Tiered Competition Status & Actions
    if (currentCampType === 'tiered' && tieredCard) {
        tieredCard.style.display = 'block';
        const ladder = currentTieredPointsLadder || [500, 400, 300, 200, 100];
        const stageMultiplier = criteria.multiplier || 1;
        const scaledLadder = ladder.map(x => Math.round(x * stageMultiplier));
        const tieredRes = currentStageTieredResults && currentStageTieredResults[stageId];

        if (isClosed) {
            const activeMultiplier = (tieredRes && tieredRes.multiplier !== undefined) ? tieredRes.multiplier : stageMultiplier;
            const effectiveLadder = ladder.map(x => Math.round(x * activeMultiplier));
            let resRowsHtml = '';
            if (tieredRes && Array.isArray(tieredRes.results)) {
                resRowsHtml = tieredRes.results.map(r => {
                    const scoreText = (r.isDnf || r.rank === '-') 
                        ? '۰ امتیاز (عدم اتمام)' 
                        : (activeMultiplier !== 1 
                            ? `<span style="opacity: 0.8; font-size: 13px; margin-left: 4px;">(${faN(r.baseScore || Math.round(r.assignedScore / activeMultiplier))} × ${faN(activeMultiplier)})</span> ${faN(r.assignedScore)} امتیاز` 
                            : `${faN(r.assignedScore)} امتیاز`);
                    return `
                            <div style="display: flex; justify-content: space-between; align-items: center; padding: 7px 12px; background: rgba(255,255,255,0.06); border-radius: 8px; margin-top: 5px; font-size: 14px;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="font-weight: 800; min-width: 60px; color: ${r.rank === 1 ? 'var(--tx-gold)' : (r.rank === 2 ? 'var(--tx-silver)' : (r.rank === 3 ? 'var(--tx-bronze)' : 'var(--text-color)'))};">
                                        ${r.isDnf || r.rank === '-' ? '<i data-lucide="ban"></i> عدم اتمام (-)' : `رتبه ${faN(r.rank)}`}
                                    </span>
                                    <span style="display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: ${safeColor(r.teamColor, '#fff')};"></span>
                                    <span style="font-weight: 700;">${esc(r.teamName)}</span>
                                </div>
                                <div style="display: flex; align-items: center; gap: 14px;">
                                    <span style="opacity: 0.8; font-size: 13px;">${r.isDnf ? 'بدون زمان (-)' : `${faN(r.rawValue)} ${criteria.unitLabel}`}</span>
                                    <span style="background: rgba(16, 185, 129, 0.2); color: var(--success-color); border: 1px solid rgba(16, 185, 129, 0.4); padding: 2px 10px; border-radius: 12px; font-weight: 800; font-size: 14px;">${scoreText}</span>
                                </div>
                            </div>
                        `;}).join('');
            }

            tieredCard.innerHTML = `
                        <div style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 12px; padding: 14px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="background: var(--success-color); color: #fff; padding: 3px 9px; border-radius: 8px; font-size: 13px; font-weight: 800;"><i data-lucide="lock"></i> بسته شده</span>
                                    <span style="font-weight: 700; color: var(--text-color);">امتیازات پلکانی محاسبه شده و به جدول اصلی اضافه شده‌اند.</span>
                                </div>
                                <button type="button" onclick="closeTieredStage('${stage.id}', true)" class="icon-btn" style="padding: 5px 12px; font-size: 13px; background: rgba(239,68,68,0.15); color: #ef4444; border-color: rgba(239,68,68,0.35); border-radius: 8px; cursor: pointer;">
                                    <i data-lucide="unlock" style="width: 13px; height: 13px;"></i> بازگشایی مرحله
                                </button>
                            </div>
                            <div style="margin-top: 8px; font-size: 13px; opacity: 0.9; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                <span>جدول پایه: ${ladder.map(faN).join('، ')}</span>
                                <span style="background: rgba(99, 102, 241, 0.25); border: 1px solid rgba(99, 102, 241, 0.4); color: var(--tx-indigo); padding: 2px 8px; border-radius: 8px; font-weight: 800;">ضریب مرحله: ×${faN(activeMultiplier)}</span>
                                <span style="color: var(--tx-green); font-weight: 700;">امتیازات اعمال شده: ${effectiveLadder.map(faN).join('، ')} امتیاز</span>
                            </div>
                            ${resRowsHtml ? `<div style="margin-top: 10px; max-height: 190px; overflow-y: auto;">${resRowsHtml}</div>` : ''}
                        </div>
                    `;
        } else {
            tieredCard.innerHTML = `
                        <div style="background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.35); border-radius: 12px; padding: 14px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="background: #f59e0b; color: #fff; padding: 3px 9px; border-radius: 8px; font-size: 13px; font-weight: 800;"><i data-lucide="hourglass"></i> در حال برگزاری</span>
                                    <strong style="color: var(--tx-blue); font-size: 14px;">مسابقه در حالت امتیازات پلکانی است</strong>
                                </div>
                                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                    <div style="display: inline-flex; align-items: center; gap: 5px; background: rgba(99, 102, 241, 0.2); border: 1px solid rgba(99, 102, 241, 0.4); padding: 3px 8px; border-radius: 8px;" title="امکان تعریف یا ویرایش ضریب این مرحله">
                                        <span style="font-size: 13px; color: var(--tx-indigo); font-weight: 700;">ضریب مرحله:</span>
                                        <input type="number" id="modalStageMultiplierInput" step="0.5" min="0.1" value="${stageMultiplier}" style="width: 55px; margin: 0; padding: 2px 4px; text-align: center; font-size: 14px; font-weight: 800; border-radius: 8px; border: 1px solid rgba(255,255,255,0.25); background: rgba(0,0,0,0.35); color: #fff;" oninput="updateModalTieredPreview('${stage.id}')">
                                    </div>
                                    <span style="font-size: 13px; opacity: 0.85; background: rgba(255,255,255,0.08); padding: 3px 8px; border-radius: 8px;">جدول پایه: ${ladder.map(faN).join('، ')}</span>
                                </div>
                            </div>
                            <div id="modalTieredMultiplierPreview" style="background: rgba(99, 102, 241, 0.12); border: 1px dashed rgba(99, 102, 241, 0.4); padding: 8px 12px; border-radius: 8px; font-size: 13px; color: var(--tx-indigo); margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
                                <span><i data-lucide="target"></i> امتیازات نهایی پلکانی (با ضریب <b id="previewMultVal">${faN(stageMultiplier)}</b>):</span>
                                <strong id="previewScaledLadder" style="color: var(--tx-sky); font-size: 14px; letter-spacing: 0.5px;">${scaledLadder.map(faN).join('، ')} امتیاز</strong>
                            </div>
                            <div style="font-size: 13px; opacity: 0.85; line-height: 1.5; margin-bottom: 12px;">
                                امتیاز دادن داوران در این تب تغییری در جدول اصلی ایجاد نمی‌کند تا زمانی که پس از تکمیل نهایی، دکمه بستن مرحله و محاسبه امتیازات را فشار دهید.
                                ${isTime ? '<br><span style="color: var(--tx-gold);"><i data-lucide="zap"></i> در آیتم‌های زمانی ثبت زمان توسط یکی از داوران کافی است. در صورت عدم اتمام مرحله، دکمه «عدم اتمام» را فعال کنید تا امتیاز آن تیم ۰ محاسبه شود.</span>' : ''}
                            </div>
                            <button type="button" id="btnCloseTieredStage" onclick="closeTieredStage('${stage.id}', false)" style="width: 100%; padding: 12px 18px; background: var(--primary); border: none; border-radius: 12px; color: #fff; font-size: 15px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 14px rgba(37,99,235,0.35);">
                                <i data-lucide="calculator" style="width: 17px; height: 17px;"></i>
                                <span>بستن مرحله و محاسبه امتیازات پلکانی</span>
                            </button>
                        </div>
                    `;
        }
    } else if (tieredCard) {
        tieredCard.style.display = 'none';
    }

    let displayList = [];
    if (scoreModalViewMode === 'ranked') {
        displayList = getRankedTeamsForStage(currentTeams, stage);
    } else {
        displayList = currentTeams.map(t => {
            const dnf = isTeamStageDnf(t, stage.id);
            return {
                team: t,
                val: getTeamStageValue(t, stage.id, isTime),
                hasRecord: hasTeamStageRecord(t, stage.id) && !dnf,
                isDnf: dnf,
                rank: null
            };
        });
    }

    displayList.forEach(item => {
        const team = item.team;
        const dnf = isTeamStageDnf(team, stage.id);
        let currentScore = ''; // no score yet: an empty field, not a zero
        if(team.stageScores && team.stageScores[stage.id] !== undefined) {
            currentScore = team.stageScores[stage.id];
        }

        // Breakdown of scores from all judges for this stage
        const jMap = (team.judgeStageScores && team.judgeStageScores[stage.id]) ? team.judgeStageScores[stage.id] : {};
        const judgeEntries = sortedJudgeEntries(team, stage.id);
        const relevantEntries = relevantJudgeEntries(team, stage.id);
        let judgesSum = Math.round(relevantEntries.reduce((sum, j) => sum + ((j.dnf || j.score === '-' || j.score === 'dnf') ? 0 : scoreNum(j.score)), 0) * 100) / 100;
        let judgesListHtml = '';

        if (judgeEntries.length > 0) {
            judgesListHtml = '<div style="display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0;">';
            judgeEntries.forEach(j => {
                const isJDnf = j.dnf || j.score === '-' || j.score === 'dnf';
                const s = isJDnf ? '-' : (parseFloat(j.score) || 0);

                const photoHtml = j.judgePhoto ? `<img src="${esc(safeUrl(j.judgePhoto))}" style="width: 22px; height: 22px; border-radius: 50%; object-fit: cover; border: 1px solid var(--glass-border);">` : '';
                const roleBadge = j.judgeRole === 'head_referee' ? 'سرداور' : 'داور';
                judgesListHtml += `
                            <div style="display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.08); border: 1px solid var(--glass-border); padding: 4px 10px; border-radius: 12px; font-size: 13px;">
                                ${photoHtml}
                                <span>${esc(j.judgeName || 'داور')} (${roleBadge}):</span>
                                <strong style="color: ${isJDnf ? '#ef4444' : 'var(--blue-color)'}; font-size: 14px;">${isJDnf ? 'عدم اتمام (-)' : `${faN(s)} ${criteria.unitLabel}`}</strong>
                                <button type="button" onclick="deleteJudgeStageScore('${stage.id}', '${team.id}', ${jsArg(j.judgeKey)})" style="background: transparent; border: none; color: var(--danger-color); cursor: pointer; padding: 0 4px; font-size: 14px; font-weight: bold;" title="حذف امتیاز این داور">×</button>
                            </div>
                        `;
            });
            judgesListHtml += '</div>';

            if (isTime) {
                // قانون ۱: نمایش ثبت‌کننده زمان
                const validTimes = relevantEntries.map(j => parseFloat(j.score)).filter(v => !isNaN(v));
                const chosenTime = validTimes.length > 0 ? validTimes[0] : (dnf ? '-' : 0);
                judgesListHtml += `
                            <div style="display: flex; align-items: center; justify-content: space-between; background: rgba(37,99,235,0.12); border: 1px solid rgba(37,99,235,0.3); border-radius: 8px; padding: 6px 12px; margin-top: 4px;">
                                <span style="font-size: 13px; font-weight: 700; color: var(--text-color);"><i data-lucide="timer" style="width: 14px; height: 14px; vertical-align: middle;"></i> زمان ملاک مرحله (قانون ۱ - اولین داور):</span>
                                <span style="font-size: 15px; font-weight: 800; color: var(--tx-blue);">${faN(chosenTime)} ${criteria.unitLabel}</span>
                            </div>
                        `;
            } else {
                judgesListHtml += `
                            <div style="display: flex; align-items: center; justify-content: space-between; background: rgba(37,99,235,0.12); border: 1px solid rgba(37,99,235,0.3); border-radius: 8px; padding: 6px 12px; margin-top: 4px;">
                                <span style="font-size: 13px; font-weight: 700; color: var(--text-color);"><i data-lucide="calculator" style="width: 14px; height: 14px; vertical-align: middle;"></i> مجموع سهم همه داوران:</span>
                                <span style="font-size: 15px; font-weight: 800; color: var(--tx-blue);">${faN(judgesSum)} ${criteria.unitLabel}</span>
                            </div>
                        `;
            }
        } else {
            judgesListHtml = '<div style="font-size: 13px; opacity: 0.6; margin-top: 6px;">هنوز داوری برای این تیم مقداری ثبت نکرده است.</div>';
        }

        let finalInputVal = '';
        if (dnf || currentScore === '-') {
            finalInputVal = '-';
        } else if (judgeEntries.length > 0) {
            if (isTime) {
                const validTimes = relevantEntries.map(j => parseFloat(j.score)).filter(v => !isNaN(v));
                finalInputVal = validTimes.length > 0 ? validTimes[0] : '-';
            } else {
                finalInputVal = judgesSum;
            }
        } else {
            finalInputVal = currentScore;
        }

        const rankBadgeHtml = (scoreModalViewMode === 'ranked') ? getRankBadgeHtml(item.rank, item.isDnf) : '';

        // قانون ۳: دکمه - در آیتم‌های زمانی
        const dnfButtonHtml = isTime ? `
                    <button type="button" class="stage-dnf-toggle-btn ${finalInputVal === '-' ? 'dnf-active' : ''}" id="dnf_btn_${team.id}" onclick="toggleModalTeamDnf('${team.id}')" title="عدم اتمام مرحله (DNF - امتیاز ۰)">
                        <span>- عدم اتمام</span>
                    </button>
                ` : '';

        list.innerHTML += `
                    <div class="glass" style="display: flex; flex-direction: column; padding: 12px 16px; border-radius: 12px; border-right: 5px solid ${safeColor(team.color, '#fff')}; gap: 4px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                            <div style="display: flex; align-items: center; gap: 10px;">
                                ${rankBadgeHtml}
                                <div style="width: 14px; height: 14px; border-radius: 50%; background: ${safeColor(team.color, '#fff')}; flex-shrink: 0;"></div>
                                <span style="font-weight: bold; font-size: 16px;">${esc(team.name)}</span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                ${dnfButtonHtml}
                                ${isRankedTimeStage(stage) && team.stageScores[stage.id] !== undefined ? `<b class="stage-rank-points">${faN(team.stageScores[stage.id])} امتیاز</b>` : ''}
                                <span style="font-size: 13px; opacity: 0.75;">مقدار (${criteria.unitLabel}):</span>
                                <input type="text" id="score_${team.id}" value="${esc(finalInputVal)}" placeholder="—" data-orig="${esc(finalInputVal)}" data-dnf="${finalInputVal === '-' ? 'true' : 'false'}" class="stage-input" style="width: 85px; height: 35px; padding: 4px; text-align: center; font-size: 16px; font-weight: 800; color: ${finalInputVal === '-' ? '#ef4444' : 'inherit'};">
                            </div>
                        </div>
                        ${judgesListHtml}
                    </div>
                `;
    });
    if (isLocked) document.querySelectorAll('#scoreTeamsList input, #scoreTeamsList button, #scoreStageTieredCard input, #scoreStageTieredCard button').forEach(el => { el.disabled = true; });
    Object.entries(typed).forEach(([id, v]) => {
        const input = document.getElementById(id);
        if (input) { input.value = v.value; input.dataset.dnf = v.dnf; }
    });
    if (typeof refreshIcons === 'function') refreshIcons();
}

async function deleteJudgeStageScore(stageId, teamId, judgeKey) {
    if (isLocked) return uiAlert("مسابقه قفل است.");
    if (!await uiConfirm("آیا از حذف امتیاز این داور برای این تیم اطمینان دارید؟")) return;

    fetch(`/api/judge_stage_score?id=${campId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            stageId,
            action: 'delete',
            targetJudgeKey: judgeKey,
            singleScore: { teamId, score: 0 }
        })
    })
    .then(jsonOrThrow)
    .then(res => {
        if (res.teams) {
            currentTeams = res.teams;
            ensureLogsFormat(currentTeams);
        }
        renderScoreModalTeams(stageId);
        renderPreviewBoard();
    })
    .catch(e => window.showToast('حذف امتیاز انجام نشد: ' + e.message, 'error'));
}

// Sends only the values the operator actually changed, as a manual correction for that team.
function saveScores() {
    if (isLocked) return;
    const stageId = document.getElementById('currentStageId').value;
    const scores = {};
    let invalid = null, cleared = null;
    currentTeams.forEach(team => {
        const input = document.getElementById(`score_${team.id}`);
        if (!input) return;
        const rawVal = input.value.trim();
        const isDnf = rawVal === '-' || rawVal.toLowerCase() === 'dnf' || input.dataset.dnf === 'true';
        const orig = input.dataset.orig;
        if (!isDnf && rawVal === '') { if (orig !== '') cleared = cleared || input; return; }
        const val = isDnf ? '-' : parseScoreInput(rawVal);
        if (!isDnf && isNaN(val)) { invalid = invalid || input; return; }
        if (isDnf ? orig !== '-' : (orig === '' || orig === '-' || parseFloat(orig) !== val)) scores[team.id] = val;
    });
    if (invalid || cleared) {
        showFloatingError(invalid ? 'مقدار واردشده معتبر نیست. نمونه: ۸۳٫۵ یا ۱:۲۳٫۵' : 'خالی کردن کادر نمره را حذف نمی‌کند. برای امتیاز صفر عدد ۰ را بنویسید؛ برای حذف، دکمه حذف کنار نمره داور را بزنید.');
        (invalid || cleared).focus();
        return;
    }
    if (Object.keys(scores).length === 0) {
        FormGuard.reset('score');
        document.getElementById('scoreModal').style.display = 'none';
        return;
    }
    fetch(`/api/stage_scores?id=${campId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stageId, scores })
    })
    .then(jsonOrThrow)
    .then(res => {
        if (res.teams) { currentTeams = res.teams; ensureLogsFormat(currentTeams); }
        renderPreviewBoard();
        FormGuard.reset('score');
        document.getElementById('scoreModal').style.display = 'none';
        showToast('نمرات ذخیره شد.', 'success');
    })
    .catch(e => window.showToast('ذخیره نمرات انجام نشد: ' + e.message, 'error'));
}
