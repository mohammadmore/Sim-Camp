// Score history of one team (view, correct, delete).

// Logs Modal Logic
let currentLogsTeamId = null;

let logsModalOriginal = {};

function openLogsModal(teamId) {
    currentLogsTeamId = teamId;
    const team = currentTeams.find(t => t.id === teamId);
    document.getElementById('logsTeamName').innerText = 'تاریخچه امتیازات: ' + team.name;
    const list = document.getElementById('logsList');
    list.innerHTML = '';
    
    let allLogs = [];
    if (team.scoreLogs) {
        allLogs = allLogs.concat(team.scoreLogs);
    }
    if (team.stageScores) {
        for (let sId in team.stageScores) {
            allLogs.push({
                id: 'stage_' + sId,
                type: 'stage',
                stageId: sId,
                value: team.stageScores[sId],
                timestamp: 0
            });
        }
    }
    
    logsModalOriginal = {};
    allLogs.forEach(l => { logsModalOriginal[l.id] = l.value; });
    FormGuard.reset('logs');

    if (allLogs.length === 0) {
        list.innerHTML = '<p style="text-align:center; opacity:0.7;">هیچ امتیازی ثبت نشده است.</p>';
    } else {
        const sortedLogs = allLogs.sort((a,b) => b.timestamp - a.timestamp);
        sortedLogs.forEach(log => {
            let title = log.type === 'stage' ? 'مرحله: ' + (currentStages.find(s => s.id === log.stageId)?.name || 'نامشخص') + ' ' + (isRankedTimeStage(currentStages.find(s => s.id === log.stageId)) ? '(از روی رتبه زمان)' : '(مجموع داوران)') : 'امتیاز لحظه‌ای (دستی)';
            let tagBadge = log.tag ? `<span class="log-tag-badge"><i data-lucide="tag" style="width: 11px; height: 11px;"></i> ${esc(log.tag)}</span>` : '';
            let dateStr = log.timestamp === 0 ? 'ثبت گروهی' : new Date(log.timestamp).toLocaleTimeString(I18N.locale);
            let userStr = '';
            if (log.user) {
                const logPic = log.user.profilePic || log.user.photo || log.user.avatar || log.user.image;
                const logName = (log.user.firstName ? `${log.user.firstName} ${log.user.lastName || ''}`.trim() : log.user.username) || '';
                userStr = `
                            <div style="font-size: 13px; color: var(--blue-color); margin-top: 3px; display: flex; align-items: center; gap: 6px;">
                                ${logPic ? `<img src="${esc(safeUrl(logPic))}" alt="${esc(logName)}" style="width: 20px; height: 20px; border-radius: 50%; object-fit: cover; border: 1px solid var(--glass-border); display: block;" onerror="this.style.display='none'">` : ''}
                                <span>توسط: ${esc(logName)}${log.type === 'cancelled' ? '، لغو شده' : ''}</span>
                            </div>
                        `;
            }
            
            let stageJudgesStr = '';
            if (log.type === 'stage' && team.judgeStageScores && team.judgeStageScores[log.stageId]) {
                const jEntries = Object.values(team.judgeStageScores[log.stageId]);
                if (jEntries.length > 0) {
                    stageJudgesStr = '<div style="font-size: 13px; opacity: 0.9; margin-top: 4px; display: flex; flex-wrap: wrap; gap: 5px;">';
                    jEntries.forEach(je => {
                        const rBadge = je.judgeRole === 'head_referee' ? 'سرداور' : 'داور';
                        stageJudgesStr += `<span style="background: rgba(255,255,255,0.08); padding: 2px 7px; border-radius: 8px; border: 1px solid var(--glass-border);">${esc(je.judgeName || 'داور')} (${rBadge}): <strong style="color:var(--blue-color);">${esc(je.score)}</strong></span>`;
                    });
                    stageJudgesStr += '</div>';
                }
            }

            let editUI = '';
            if (currentUser && currentUser.role !== 'referee' && !isLocked && !(log.type === 'stage' && isRankedTimeStage(currentStages.find(s => s.id === log.stageId)))) {
                editUI = `
                            <div style="display: flex; align-items: center; gap: 10px;">
                                <input type="number" class="log-val-input" value="${esc(log.value)}" style="width: 70px; height: 35px; font-size: 16px; padding: 0 5px; text-align: center; border-radius: 8px; border: 1px solid var(--glass-border); background: var(--input-bg); color: var(--text-color);">
                                <button onclick="confirmRemoveItem(this, 'log')" style="background: var(--danger-bg); color: var(--danger-color); padding: 5px 10px; border-radius: 8px; border:none; cursor:pointer; font-size: 16px;" title="حذف"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
                            </div>
                        `;
            } else {
                editUI = `<div style="font-size: 18px; font-weight: bold; margin-left: 15px;">${esc(log.value)}</div>`;
            }
            
            list.innerHTML += `
                        <div class="glass log-item" data-id="${esc(log.id)}" style="display: flex; justify-content: space-between; align-items: center; padding: 10px 15px;">
                            <div>
                                <div style="font-weight: bold; font-size: 15px; display: flex; align-items: center; gap: 6px;">${esc(title)} ${tagBadge}</div>
                                <div style="font-size: 13px; opacity: 0.6; margin-top: 3px;">${dateStr}</div>
                                ${userStr}
                                ${stageJudgesStr}
                            </div>
                            ${editUI}
                        </div>
                    `;
        });
        if(typeof refreshIcons === 'function') refreshIcons();
    }
    const saveBtn = document.querySelector('#logsModal button[onclick="saveLogs()"]');
    if (isLocked || (currentUser && currentUser.role === 'referee')) {
        saveBtn.style.display = 'none';
    } else {
        saveBtn.style.display = 'block';
    }
    document.getElementById('logsModal').style.display = 'flex';
}

// Sends only what the operator changed, so scores recorded meanwhile by others are kept.
function saveLogs() {
    if(isLocked) return;
    const team = currentTeams.find(t => t.id === currentLogsTeamId);
    if (!team) return;
    const values = {}, stageValues = {}, removed = [], removedStages = [];
    const present = new Set();
    document.querySelectorAll('#logsList .log-item').forEach(el => {
        const id = el.dataset.id;
        present.add(id);
        const input = el.querySelector('.log-val-input');
        if (!input) return;
        const orig = logsModalOriginal[id];
        const typed = input.value.trim();
        const unchanged = typed === '' ? isNaN(parseFloat(orig)) : parseFloat(typed) === scoreNum(orig) && !isNaN(parseFloat(orig));
        if (unchanged) return;
        const newVal = parseFloat(typed) || 0;
        if (id.startsWith('stage_')) stageValues[id.slice(6)] = newVal;
        else values[id] = newVal;
    });
    Object.keys(logsModalOriginal).forEach(id => {
        if (present.has(id)) return;
        if (id.startsWith('stage_')) removedStages.push(id.slice(6));
        else removed.push(id);
    });

    fetch(`/api/team_logs?id=${campId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId: team.id, values, stageValues, removed, removedStages })
    })
    .then(jsonOrThrow)
    .then(res => {
        if (res.teams) { currentTeams = res.teams; ensureLogsFormat(currentTeams); }
        renderPreviewBoard();
        FormGuard.reset('logs');
        document.getElementById('logsModal').style.display = 'none';
        showToast('تغییرات ذخیره شد.', 'success');
    })
    .catch(e => window.showToast('ذخیره تغییرات انجام نشد: ' + e.message, 'error'));
}
