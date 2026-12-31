// Starts the page. Loaded last, when every other file is ready: camp title, saved session, polling.

if (campId) {
    fetch('/api?action=info&id=' + campId)
    .then(res => res.json())
    .then(data => {
        if (!data.success && !data.error) { // with an error: the server is busy or starting
            Auth.clear();
            showCampProblem('مسابقه‌ای با این لینک پیدا نشد.');
            return;
        }
        if (data.success) {
            if (data.logo) {
                const img = document.getElementById('loginLogo');
                img.src = data.logo;
                img.style.display = 'inline-block';
            }
            if (!data.logo) document.getElementById('loginMonogram').textContent = monogram(data.orgName || data.title);
            if (data.orgName) {
                document.getElementById('loginOrgName').innerText = data.orgName;
            }
            if (data.title) {
                document.getElementById('loginCampTitle').innerText = data.title;
            }
        }
    }).catch(err => console.error(err));
}

// A wrong or incomplete link: say so in place of the sign-in form.
function showCampProblem(text) {
    document.getElementById('loginSection').innerHTML = `<div class="empty-state"><span class="empty-icon"><i data-lucide="link-2-off"></i></span>${esc(text)}<br><small>لینک یا کد QR را دوباره از برگزارکننده بگیرید.</small></div>`;
    refreshIcons();
}

// Phones are personal: stay signed in there unless it is switched off.
document.getElementById('opKeep').checked = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

if (!campId) showCampProblem('شناسه مسابقه در لینک وجود ندارد.');
else document.getElementById('boardLink').href = `board.html?id=${campId}`;

let lastPollEtag = null, unchangedPolls = 0, pollBusy = false, pollAfter = 0;

setInterval(() => {
    // Nothing to refresh before login or in a background tab; never two polls at once on a slow network.
    if (!currentUser || document.hidden || pollBusy || Date.now() < pollAfter) return;
    pollBusy = true;
    fetch(`/api?action=poll&id=${campId}`)
    .then(res => {
        if (res.status === 429 || res.status === 503) pollAfter = Date.now() + 1000 * Math.min(30, parseInt(res.headers.get('Retry-After'), 10) || 10);
        if (!res.ok) return Promise.reject();
        // Same version as last time (the server answered "304 Not Modified"): nothing to redraw
        // (a full redraw still happens every few polls, in case the screen changed locally).
        const etag = res.headers.get('ETag');
        if (etag && etag === lastPollEtag && ++unchangedPolls < 5) return null;
        lastPollEtag = etag;
        unchangedPolls = 0;
        return res.json();
    })
    .then(data => {
    ConnectionStatus.ok();
    if (!data) return;
    Inbox.onState(data);
    if (RefDesk.practising) return; // a referee is trying things out: what the server has is shown again afterwards
    isLocked = data.locked;
    currentTeams = data.teams;
    currentNumLang = data.numLang || 'fa';
    currentDir = data.dir || 'rtl';
    if (data.orgName !== undefined) currentOrgName = data.orgName;
    if (data.title !== undefined) currentTitle = data.title;
    if (data.logo !== undefined) currentLogo = data.logo;
    I18N.campLang(data.uiLang, data);
    if (data.fieldJudgingMode) currentFieldJudgingMode = data.fieldJudgingMode;
    if (data.fieldJudgingValues) currentFieldJudgingValues = data.fieldJudgingValues;
    if (data.positiveTags) currentPositiveTags = data.positiveTags;
    if (data.negativeTags) currentNegativeTags = data.negativeTags;
    if (data.campType) currentCampType = data.campType;
    if (data.tieredPointsLadder) currentTieredPointsLadder = data.tieredPointsLadder;
    currentTimeScoring = data.timeScoring || 'seconds';
    if (data.closedStages) currentClosedStages = data.closedStages;
    if (data.stageTieredResults) currentStageTieredResults = data.stageTieredResults;
    currentActiveStageId = data.activeStageId || null;
    currentAnnouncement = data.announcement || null;
    if (data.stages) currentStages = data.stages;
    ensureLogsFormat(currentTeams);
    if (window.OPF) OPF.onData(data);
    
    if (fjSelectedTeamId) {
        const sel = currentTeams.find(t => t.id === fjSelectedTeamId);
        if (sel && typeof updateFjSelectedTeamBanner === 'function') updateFjSelectedTeamBanner(sel);
    }
    
    // Sync UI lock state
    syncFjLock();
    if (document.getElementById('fieldJudgingModal').style.display === 'flex') refreshFjFromPoll();
    const lockWarn = document.getElementById('lockWarning');
    const btnSet = document.getElementById('btnSettings');
    if (isLocked) {
        lockWarn.style.display = 'flex';
        btnSet.disabled = true; btnSet.style.opacity = '0.5';
    } else {
        lockWarn.style.display = 'none';
        btnSet.disabled = false; btnSet.style.opacity = '1';
    }
    
    if (document.getElementById('operatorSection').style.display === 'block') {
        renderPreviewBoard();
        renderStagesButtons();
    }
}).catch(e => { ConnectionStatus.fail(); }).finally(() => { pollBusy = false; }); }, 2000);

// "Back" on phones: from a team to the list of teams, from another part of the panel to the scores.
BackNav.handler = () => {
    if (document.getElementById('fieldJudgingModal').style.display === 'flex') {
        if (currentJudgingTab !== 'field' || !fjSelectedTeamId) return false;
        backToFjGrid();
        return true;
    }
    const pane = document.getElementById('operatorSection').dataset.pane;
    if (!currentUser || pane === 'score') return false;
    setOpPane('score');
    return true;
};

// Auto-restore login on page refresh (with the session token, never the password)
// A personal QR card (#k=…) signs in at once; the code leaves the address bar immediately.
const cardLink = (/^#k=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(window.location.hash) || [])[1];
if (cardLink) history.replaceState(null, '', window.location.pathname + window.location.search);
setTimeout(() => {
    if (!campId) return;
    if (cardLink) login({ link: cardLink });
    else if (Auth.get()) login({ restore: true });
}, 150);
// A card scanned while the page is already open (same address, new hash).
window.addEventListener('hashchange', () => { if (/^#k=/.test(window.location.hash)) window.location.reload(); });
