// Operator dashboard: stage buttons, the team list, instant scores with undo, CSV export.

// Row colours depend on the theme.
new MutationObserver(() => { if (currentUser && currentTeams.length) renderPreviewBoard(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// Phones show one part of the panel at a time (bottom bar).
function setOpPane(name) {
    document.getElementById('operatorSection').dataset.pane = name;
    document.querySelectorAll('.op-dock button').forEach(b => b.classList.toggle('on', b.dataset.pane === name));
    window.scrollTo(0, 0);
    if (name !== 'score') BackNav.arm();
}

function stageHasScore(team, stageId) {
    const v = team.stageScores && team.stageScores[stageId];
    if (v !== undefined && v !== null && v !== '') return true;
    const judges = team.judgeStageScores && team.judgeStageScores[stageId];
    return !!judges && Object.keys(judges).length > 0;
}

function renderStagesButtons() {
    const container = document.getElementById('stagesButtons');
    const html = currentStages.map(stage => {
        const criteria = getStageCriteria(stage);
        const done = currentTeams.filter(t => stageHasScore(t, stage.id)).length;
        const closed = currentCampType === 'tiered' && currentClosedStages && currentClosedStages[stage.id];
        const icon = closed ? 'lock' : criteria.unit === 'time' ? 'timer' : '';
        const mult = stage.multiplier && stage.multiplier !== 1 ? `<small title="ضریب">×${fmtNum(stage.multiplier, currentNumLang)}</small>` : '';
        const cls = `op-stage${stage.id === currentActiveStageId ? ' now' : ''}${closed ? ' closed' : ''}`;
        return `<button type="button" class="${cls}" onclick="openScoreModal('${stage.id}')" title="${esc(criteria.descText)}">${icon ? `<i data-lucide="${icon}"></i>` : ''}<span>${esc(stage.name)}</span>${mult}<span class="op-count${done && done === currentTeams.length ? ' full' : ''}" dir="ltr">${fmtNum(done, currentNumLang)}/${fmtNum(currentTeams.length, currentNumLang)}</span></button>`;
    }).join('');
    if (container.dataset.html !== html) { container.innerHTML = html; container.dataset.html = html; }
    container.parentElement.hidden = !currentStages.length;
}

function toggleSign(teamId) {
    if(isLocked) return;
    signs[teamId] = signs[teamId] === '-' ? '+' : '-';
    showSign(teamId);
}

function showSign(teamId) {
    const btn = document.getElementById('tgl-' + teamId);
    const minus = signs[teamId] === '-';
    btn.innerText = minus ? '−' : '+';
    btn.classList.toggle('neg', minus);
    document.getElementById('inp-' + teamId).classList.toggle('neg', minus);
}

function applyInstant(teamId) {
    if(isLocked) return;
    const inp = document.getElementById('inp-' + teamId);
    const val = Math.round(parseFloat(toEnDigits(inp.value)) * 100) / 100;
    if (!val) { inp.focus(); return; }
    
    const delta = signs[teamId] === '-' ? -val : val;
    const typed = inp.value;
    inp.value = '';
    const clientLogId = newClientLogId();
    const team = currentTeams.find(t => t.id === teamId);
    
    OfflineQueue.send(`/api/instant?id=${campId}`, { teamId, delta, clientLogId }, `${fmtNum(delta, currentNumLang)} برای ${team ? team.name : ''}`).then(res => {
        if (team && !res.duplicate) addLocalScore(team, delta, clientLogId);
        startUndoTimer(teamId, clientLogId);
        if (res.queued) window.showToast('اینترنت قطع است؛ امتیاز در صف ارسال قرار گرفت و خودکار ارسال می‌شود.', 'error');
    }).catch(e => {
        if (!inp.value) inp.value = typed;
        window.showToast('امتیاز ثبت نشد: ' + e.message, 'error');
    });
}

// Shows a new score at once; the next poll brings the server's copy.
function addLocalScore(team, delta, logId) {
    const t = currentTeams.find(x => x.id === team.id);
    if (!t || t.scoreLogs.some(l => l.id === logId)) return;
    t.scoreLogs.push({ id: logId, type: 'instant', value: delta, createdAt: Date.now(), user: currentUser });
    t.score = Math.round((scoreNum(t.score) + delta) * 100) / 100;
    renderPreviewBoard();
}

function removeLocalScore(logId) {
    currentTeams.forEach(t => {
        const l = t.scoreLogs.find(x => x.id === logId && x.type === 'instant');
        if (!l) return;
        l.type = 'cancelled';
        t.score = Math.round((scoreNum(t.score) - scoreNum(l.value)) * 100) / 100;
    });
    renderPreviewBoard();
}

function handleInstantInputKey(event, teamId) {
    const inp = document.getElementById('inp-' + teamId);
    if (event.key === '-' || event.key === 'Subtract') {
        event.preventDefault();
        if (signs[teamId] !== '-') toggleSign(teamId);
    } else if (event.key === '+' || event.key === 'Add') {
        event.preventDefault();
        if (signs[teamId] !== '+') toggleSign(teamId);
    } else if (event.key === 'Enter') {
        event.preventDefault();
        applyInstant(teamId); // a mistake is taken back with «لغو»
    } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusNextInput(inp, 1);
    } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusNextInput(inp, -1);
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

// For 8 seconds the history button of the row becomes «لغو»; the entry stays free for the next score.
function startUndoTimer(teamId, logId) {
    const btn = document.getElementById('undo-btn-' + teamId);
    if (!btn) return;
    const row = btn.closest('.op-board-row'), left = document.getElementById('undo-timer-' + teamId);
    let timeLeft = 8;
    left.innerText = fmtNum(timeLeft, currentNumLang);
    row.classList.add('can-undo');
    btn.onclick = () => undoInstant(teamId, logId);
    clearInterval(undoTimers[teamId]);
    undoTimers[teamId] = setInterval(() => {
        left.innerText = fmtNum(--timeLeft, currentNumLang);
        if (timeLeft <= 0) hideUndo(teamId);
    }, 1000);
}

function hideUndo(teamId) {
    clearInterval(undoTimers[teamId]);
    const row = document.getElementById('prev-team-' + teamId);
    if (row) row.classList.remove('can-undo');
}

function undoInstant(teamId, logId) {
    hideUndo(teamId);
    if (OfflineQueue.cancel(logId)) { removeLocalScore(logId); window.showToast('امتیاز از صف ارسال حذف شد.', 'success'); return; }
    fetch(`/api/undo_instant?id=${campId}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({logId})
    }).then(jsonOrThrow).then(() => { removeLocalScore(logId); window.showToast('امتیاز لغو شد.', 'success'); })
      .catch(e => window.showToast('لغو امتیاز انجام نشد: ' + e.message, 'error'));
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

// Phones: tapping a team opens its score entry; on a computer it just puts the cursor there.
function openOpRow(teamId) {
    const row = document.getElementById('prev-team-' + teamId);
    const open = !row.classList.contains('open');
    document.querySelectorAll('.op-board-row.open').forEach(r => r.classList.remove('open'));
    row.classList.toggle('open', open);
    const inp = document.getElementById('inp-' + teamId);
    if (open && !inp.disabled) inp.focus();
}

function filterOpRows() {
    const q = document.getElementById('opFind').value.trim().toLowerCase();
    let shown = 0;
    currentTeams.forEach(t => {
        const row = document.getElementById('prev-team-' + t.id);
        const hit = !q || String(t.name).toLowerCase().includes(q);
        if (row) row.hidden = !hit;
        if (hit) shown++;
    });
    document.getElementById('opNoMatch').hidden = shown > 0;
}

// The latest scores, whoever gave them.
function renderRecentScores() {
    const el = document.getElementById('opRecent');
    const items = [];
    currentTeams.forEach(team => (team.scoreLogs || []).forEach(l => { if (l && l.type === 'instant') items.push({ l, team, at: l.createdAt || l.timestamp || 0 }); }));
    items.sort((a, b) => b.at - a.at);
    const html = items.slice(0, 8).map(({ l, team, at }) => {
        const v = scoreNum(l.value);
        const time = new Date(at).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' });
        return `<div class="op-log"><i class="op-dot" style="background: ${safeColor(team.color, '#94a3b8')}"></i>
            <div class="op-log-who"><b>${esc(team.name)}</b><small>${l.user ? esc(displayUserName(l.user)) + (l.tag ? '، ' + esc(l.tag) : '') : esc(l.tag || '')}</small></div>
            <time>${time}</time><b class="op-delta ${v < 0 ? 'neg' : ''}" dir="ltr">${v < 0 ? '−' : '+'}${fmtNum(Math.abs(v), currentNumLang)}</b></div>`;
    }).join('') || '<p class="op-empty">هنوز امتیازی ثبت نشده است.</p>';
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

function renderPreviewBoard() {
    const board = document.getElementById('boardContainer');
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const num = v => fmtNum(v, currentNumLang);

    // The order never follows the score here: rows that jump around cause misclicks. The rank column shows the standing.
    currentTeams.forEach(team => {
        let row = document.getElementById('prev-team-' + team.id);
        if (!signs[team.id]) signs[team.id] = '+';
        if (!row) {
            row = document.createElement('div');
            row.id = 'prev-team-' + team.id;
            row.className = 'op-row op-board-row';
            row.innerHTML = `
                <span class="op-rank"></span>
                <button type="button" class="op-team" onclick="openOpRow('${team.id}')"><i class="op-dot team-color-indicator"></i><span class="team-name-op"></span></button>
                <button type="button" class="op-cell team-stages-summary" onclick="openJudgesBreakdownModal()" title="مشاهده جدول تفکیک داوران"></button>
                <span class="op-cell op-instant"></span>
                <b class="score-val" dir="ltr"></b>
                <div class="op-entry" id="ic-${team.id}">
                    <button type="button" class="instant-btn op-sign" id="tgl-${team.id}" title="تغییر بین امتیاز مثبت و منفی" onclick="toggleSign('${team.id}')">+</button>
                    <input type="number" id="inp-${team.id}" class="stage-input" placeholder="امتیاز" aria-label="امتیاز لحظه‌ای" value="" step="0.5" onkeydown="handleInstantInputKey(event, '${team.id}')" oninput="this.value = this.value.replace(/[^0-9.]/g, '').replace(/(\\..*)\\./g, '$1')">
                    <button type="button" class="instant-btn op-save" onclick="applyInstant('${team.id}')" title="ثبت امتیاز لحظه‌ای برای این تیم">ثبت</button>
                </div>
                <button type="button" class="log-btn" onclick="openLogsModal('${team.id}')" title="تاریخچه امتیازات"><i data-lucide="history"></i></button>
                <button type="button" class="op-undo" id="undo-btn-${team.id}" title="لغو آخرین امتیاز این تیم" aria-label="لغو"><i data-lucide="undo-2"></i> <span id="undo-timer-${team.id}"></span></button>`;
            board.appendChild(row);
            showSign(team.id);
        }
        const instant = (team.scoreLogs || []).reduce((sum, l) => sum + (l && l.type === 'instant' ? scoreNum(l.value) : 0), 0);
        const total = scoreNum(team.score);
        const set = (sel, text) => { const el = row.querySelector(sel); if (el.textContent !== String(text)) el.textContent = text; };
        const rank = 1 + currentTeams.filter(t => scoreNum(t.score) > total).length;
        row.classList.toggle('lead', rank === 1 && total > 0);
        row.style.setProperty('--team', safeColor(team.color, '#94a3b8'));
        row.style.backgroundColor = dark ? hexToRgba(team.color, 0.3) : rowTint(team.color, 'soft');
        set('.op-rank', num(rank));
        set('.team-name-op', team.name);
        // What is not an instant score comes from the stages (multipliers and rank points included).
        set('.team-stages-summary', num(Math.round((total - instant) * 100) / 100));
        set('.op-instant', num(Math.round(instant * 100) / 100));
        set('.score-val', num(team.score));
        row.querySelectorAll('.instant-btn, .stage-input').forEach(el => { el.disabled = !!isLocked; });
    });

    const existingIds = new Set(currentTeams.map(t => 'prev-team-' + t.id));
    Array.from(board.children).forEach(child => {
        if(!existingIds.has(child.id)) child.remove();
    });
    filterOpRows();
    renderRecentScores();
    renderStagesButtons();
}
