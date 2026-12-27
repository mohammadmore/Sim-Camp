// Operator dashboard: stage buttons, the team list, instant scores with undo, CSV export.

// Row colours depend on the theme.
new MutationObserver(() => { if (currentUser && currentTeams.length) renderPreviewBoard(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

function renderStagesButtons() {
    const container = document.getElementById('stagesButtons');
    if (currentUser && currentUser.role === 'referee') {
        container.parentElement.style.display = 'none';
        return;
    }
    container.innerHTML = '';
    currentStages.forEach(stage => {
        const btn = document.createElement('button');
        const criteria = getStageCriteria(stage);
        btn.className = 'icon-btn';
        
        let tieredBadge = '';
        if (currentCampType === 'tiered') {
            const isClosed = currentClosedStages && currentClosedStages[stage.id];
            if (isClosed) {
                tieredBadge = `<span style="font-size: 12px; margin-right: 6px; background: rgba(16, 185, 129, 0.25); border: 1px solid rgba(16, 185, 129, 0.45); color: var(--success-color); padding: 2px 7px; border-radius: 6px;">🔒 محاسبه شده</span>`;
            } else {
                tieredBadge = `<span style="font-size: 12px; margin-right: 6px; background: rgba(245, 158, 11, 0.25); border: 1px solid rgba(245, 158, 11, 0.45); color: var(--tx-amber); padding: 2px 7px; border-radius: 6px;">⏳ در حال برگزاری</span>`;
            }
        }

        let multBadge = '';
        if (stage.multiplier && stage.multiplier !== 1) {
            multBadge = `<span style="font-size: 12px; margin-right: 5px; background: rgba(99, 102, 241, 0.25); border: 1px solid rgba(99, 102, 241, 0.45); color: var(--tx-indigo); padding: 2px 7px; border-radius: 6px; font-weight: 800;" title="ضریب این مرحله ${fmtNum(stage.multiplier, currentNumLang)} است">ضریب ${fmtNum(stage.multiplier, currentNumLang)}</span>`;
        }

        btn.innerHTML = `<span style="font-size: 14px; margin-left: 6px;">${criteria.unit === 'time' ? (criteria.timeOrder === 'asc' ? '⚡' : '⏳') : '🎯'}</span> <span>${esc(stage.name)}</span> <span style="font-size: 12px; opacity: 0.85; margin-right: 6px; background: rgba(255,255,255,0.12); padding: 2px 7px; border-radius: 6px;">${criteria.badgeText}</span>${multBadge}${tieredBadge}`;
        btn.title = `ثبت و رده‌بندی برای ${esc(stage.name)} (${criteria.descText})`;
        btn.style.padding = '8px 16px';
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        if(isLocked) { btn.disabled = true; btn.style.opacity = '0.5'; }
        btn.onclick = () => openScoreModal(stage.id);
        container.appendChild(btn);
    });
}

function toggleSign(teamId) {
    if(isLocked) return;
    signs[teamId] = signs[teamId] === '-' ? '+' : '-';
    const btn = document.getElementById('tgl-' + teamId);
    const inp = document.getElementById('inp-' + teamId);
    if (signs[teamId] === '-') {
        btn.innerText = '-';
        btn.style.background = 'var(--danger-bg)'; btn.style.color = 'var(--danger-color)';
        inp.style.color = 'var(--danger-color)';
    } else {
        btn.innerText = '+';
        btn.style.background = 'rgba(0,255,136,0.3)'; btn.style.color = 'var(--success-color)';
        inp.style.color = 'var(--success-color)';
    }
}

function applyInstant(teamId) {
    if(isLocked) return;
    const inp = document.getElementById('inp-' + teamId);
    const val = parseInt(inp.value);
    if(isNaN(val) || val === 0) return;
    
    const delta = signs[teamId] === '-' ? -val : val;
    const typed = inp.value;
    inp.value = '';
    const clientLogId = newClientLogId();
    const team = currentTeams.find(t => t.id === teamId);
    
    OfflineQueue.send(`/api/instant?id=${campId}`, { teamId, delta, clientLogId }, `${fmtNum(delta, currentNumLang)} برای ${team ? team.name : ''}`).then(res => {
        startUndoTimer(teamId, clientLogId);
        if (res.queued) window.showToast('اینترنت قطع است؛ امتیاز در صف ارسال قرار گرفت و خودکار ارسال می‌شود.', 'error');
    }).catch(e => {
        if (!inp.value) inp.value = typed;
        window.showToast('امتیاز ثبت نشد: ' + e.message, 'error');
    });
}

let instantConfirmState = {};

function handleInstantInputKey(event, teamId) {
    const inp = document.getElementById('inp-' + teamId);
    const btn = inp.parentElement.querySelector('button:last-child');
    if (event.key === '-' || event.key === 'Subtract') {
        event.preventDefault();
        if (signs[teamId] !== '-') toggleSign(teamId);
        resetConfirm(teamId, inp, btn);
    } else if (event.key === '+' || event.key === 'Add') {
        event.preventDefault();
        if (signs[teamId] !== '+') toggleSign(teamId);
        resetConfirm(teamId, inp, btn);
    } else if (event.key === 'Enter') {
        event.preventDefault();
        const val = parseInt(inp.value);
        if(isNaN(val) || val === 0) return;
        
        if (!instantConfirmState[teamId]) {
            instantConfirmState[teamId] = true;
            inp.style.background = 'rgba(255, 165, 0, 0.3)';
            btn.innerText = 'تایید؟';
            btn.style.background = 'rgba(255, 165, 0, 0.3)';
            
            setTimeout(() => {
                if (instantConfirmState[teamId]) {
                    resetConfirm(teamId, inp, btn);
                }
            }, 4000);
        } else {
            resetConfirm(teamId, inp, btn);
            applyInstant(teamId);
        }
    } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusNextInput(inp, 1);
    } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusNextInput(inp, -1);
    } else {
        // If they type numbers, just reset the confirm state
        if(instantConfirmState[teamId] && (event.key >= '0' && event.key <= '9' || event.key === 'Backspace')) {
            resetConfirm(teamId, inp, btn);
        }
    }
}

function focusNextInput(currentInput, direction) {
    const inputs = Array.from(document.querySelectorAll('.stage-input[id^="inp-"]'));
    const idx = inputs.indexOf(currentInput);
    if (idx > -1) {
        let nextIdx = idx + direction;
        if (nextIdx >= 0 && nextIdx < inputs.length) {
            inputs[nextIdx].focus();
        }
    }
}

let undoTimers = {};

function startUndoTimer(teamId, logId) {
    const ic = document.getElementById('ic-' + teamId);
    const uc = document.getElementById('uc-' + teamId);
    const btn = document.getElementById('undo-btn-' + teamId);
    const timerSpan = document.getElementById('undo-timer-' + teamId);
    
    if(ic) ic.style.display = 'none';
    if(uc) uc.style.display = 'flex';
    
    btn.onclick = () => undoInstant(teamId, logId);
    
    let timeLeft = 8;
    timerSpan.innerText = timeLeft;
    
    if(undoTimers[teamId]) clearInterval(undoTimers[teamId]);
    
    undoTimers[teamId] = setInterval(() => {
        timeLeft--;
        timerSpan.innerText = timeLeft;
        if(timeLeft <= 0) {
            clearInterval(undoTimers[teamId]);
            if(uc) uc.style.display = 'none';
            if(ic) ic.style.display = 'flex';
        }
    }, 1000);
}

function undoInstant(teamId, logId) {
    if(undoTimers[teamId]) clearInterval(undoTimers[teamId]);
    const ic = document.getElementById('ic-' + teamId);
    const uc = document.getElementById('uc-' + teamId);
    if(uc) uc.style.display = 'none';
    if(ic) ic.style.display = 'flex';
    
    if (OfflineQueue.cancel(logId)) { window.showToast('امتیاز از صف ارسال حذف شد.', 'success'); return; }
    fetch(`/api/undo_instant?id=${campId}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({logId})
    }).then(jsonOrThrow).catch(e => window.showToast('لغو امتیاز انجام نشد: ' + e.message, 'error'));
}

function exportCSV() {
    let csv = '\uFEFF' + I18N.t('شناسه,نام تیم,امتیاز مراحل,امتیاز لحظه‌ای,امتیاز کل') + '\n';
    currentTeams.forEach(t => {
        let sSum = 0; for(let s in t.stageScores) sSum += scoreNum(t.stageScores[s]);
        let lSum = (t.scoreLogs||[]).reduce((a,b) => a + (b.type!=='cancelled'?scoreNum(b.value):0), 0);
        csv += [t.id, t.name, sSum, lSum, t.score].map(csvCell).join(',') + '\n';
    });
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `scores_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
}

function resetConfirm(teamId, inp, btn) {
    instantConfirmState[teamId] = false;
    if (inp) inp.style.background = 'var(--input-bg)';
    if (btn) {
        btn.innerText = 'ثبت';
        btn.style.background = 'rgba(255,255,255,0.1)';
    }
}

function renderPreviewBoard() {
    const board = document.getElementById('boardContainer');
    const ROW_HEIGHT = 80; 
    
    // FIX: DO NOT SORT visually in the operator panel! This prevents misclicks when updating scores rapidly.
    const displayTeams = currentTeams; 
    
    displayTeams.forEach((team, index) => {
        let row = document.getElementById('prev-team-' + team.id);
        if (!signs[team.id]) signs[team.id] = '+';
        const signColor = signs[team.id] === '-' ? 'var(--danger-color)' : 'var(--success-color)';
        const signBg = signs[team.id] === '-' ? 'var(--danger-bg)' : 'rgba(0,255,136,0.3)';
        
        if (!row) {
            row = document.createElement('div');
            row.id = 'prev-team-' + team.id;
            row.className = 'op-board-row';
            let stageSumForTeam = 0;
            if (team.stageScores) {
                for (let s in team.stageScores) stageSumForTeam += scoreNum(team.stageScores[s]);
            }
            row.innerHTML = `
                        <div class="team-row" style="border-right: 10px solid ${safeColor(team.color, '#fff')}; padding: 10px 15px; background-color: ${hexToRgba(team.color, 0.3)};">
                            <div style="display: flex; align-items: center; gap: 12px; width: 30%; min-width: 0;">
                                <div class="team-color-indicator" style="width: 25px; height: 25px; border-radius: 50%; background: ${safeColor(team.color, '#fff')}; flex-shrink: 0;"></div>
                                <div style="display: flex; flex-direction: column; min-width: 0;">
                                    <h3 class="team-name-op" style="margin: 0; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${esc(team.name)}</h3>
                                    <span class="team-stages-summary" onclick="openJudgesBreakdownModal()" style="font-size: 12px; opacity: 0.85; cursor: pointer; color: var(--blue-color); display: flex; align-items: center; gap: 4px; margin-top: 2px;" title="مشاهده جدول تفکیک داوران"><i data-lucide="layers" style="width: 12px; height: 12px;"></i> مراحل: <strong>${stageSumForTeam}</strong> (مجموع داوران)</span>
                                </div>
                            </div>
                            
                            <div class="input-actions-container" id="ic-${team.id}" style="display: flex; align-items: center; justify-content: center; gap: 8px; width: 40%;">
                                <input type="number" id="inp-${team.id}" class="stage-input" placeholder="امتیاز" aria-label="امتیاز لحظه‌ای" style="width: 60px; height: 35px; font-size: 18px; color: ${signColor}; padding: 0 5px; text-align: center;" value="" inputmode="numeric" onkeydown="handleInstantInputKey(event, '${team.id}')" oninput="this.value = this.value.replace(/[^0-9]/g, '')">
                                <button class="instant-btn" id="tgl-${team.id}" title="تغییر بین امتیاز مثبت و منفی" onclick="toggleSign('${team.id}')" style="background: ${signBg}; color: ${signColor}; width: 35px; height: 35px; border-radius: 5px; font-weight: bold; font-size: 20px;">${signs[team.id]}</button>
                                <button class="instant-btn" onclick="applyInstant('${team.id}')" title="ثبت امتیاز لحظه‌ای برای این تیم" style="background: rgba(255,255,255,0.1); width: 45px; height: 35px; border-radius: 5px; border: 1px solid var(--glass-border);">ثبت</button>
                            </div>
                            <div class="undo-container" id="uc-${team.id}" style="display: none; align-items: center; justify-content: center; width: 40%;">
                                <button onclick="undoInstant('${team.id}', '')" title="لغو آخرین تغییر امتیاز لحظه‌ای" id="undo-btn-${team.id}" style="background: var(--danger-bg); color: var(--danger-color); height: 35px; border-radius: 5px; border: 1px solid var(--danger-color); padding: 0 15px; font-weight: bold; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                                    <i data-lucide="x-circle" style="width: 18px;"></i>
                                    لغو (<span id="undo-timer-${team.id}">8</span>)
                                </button>
                            </div>

                            <div style="display: flex; align-items: center; justify-content: flex-end; gap: 15px; width: 30%;">
                                <h3 class="score-val" dir="ltr" style="margin: 0; font-size: 26px;">${fmtNum(team.score, currentNumLang)}</h3>
                                <button class="icon-btn log-btn" onclick="openLogsModal('${team.id}')" title="تاریخچه امتیازات" style="padding: 5px 10px; font-size: 18px;"><i data-lucide="history"></i></button>
                            </div>
                        </div>
                    `;
            board.appendChild(row);
        }
            refreshIcons();
        
        row.querySelector('.team-row').style.borderRightColor = team.color;
        row.querySelector('.team-row').style.backgroundColor = document.documentElement.getAttribute('data-theme') === 'dark' ? hexToRgba(team.color, 0.3) : rowTint(team.color, 'soft');
        row.querySelector('.team-color-indicator').style.background = team.color;
        row.querySelector('h3').innerText = team.name;
        row.querySelector('.score-val').innerText = fmtNum(team.score, currentNumLang);
        const sSumEl = row.querySelector('.team-stages-summary');
        if (sSumEl) {
            let curStageSum = 0;
            if (team.stageScores) {
                for (let s in team.stageScores) curStageSum += scoreNum(team.stageScores[s]);
            }
            sSumEl.innerHTML = `<i data-lucide="layers" style="width: 12px; height: 12px;"></i> مراحل: <strong>${fmtNum(curStageSum, currentNumLang)}</strong> (مجموع داوران)`;
        }
        
        const btns = row.querySelectorAll('.instant-btn');
        const inp = row.querySelector('.stage-input');
        const logBtn = row.querySelector('.log-btn');
        if(isLocked) {
            btns.forEach(b => { b.disabled = true; b.style.opacity = '0.5'; });
            inp.disabled = true; inp.style.opacity = '0.5';
            logBtn.disabled = true; logBtn.style.opacity = '0.5';
        } else {
            btns.forEach(b => { b.disabled = false; b.style.opacity = '1'; });
            inp.disabled = false; inp.style.opacity = '1';
            logBtn.disabled = false; logBtn.style.opacity = '1';
        }

        // row.style.top = index * ROW_HEIGHT + 'px';
    });

    const existingIds = new Set(displayTeams.map(t => 'prev-team-' + t.id));
    Array.from(board.children).forEach(child => {
        if(!existingIds.has(child.id)) child.remove();
    });

    board.style.height = 'auto';
}
