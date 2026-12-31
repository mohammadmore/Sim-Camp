// Where the data comes from: the long connection, polling when that fails, and applying changes.

// Live data: one long connection (server-sent events). Shared hosts often buffer or limit
// those, so when the first message does not arrive, or the connection is refused, the board
// asks every 2 seconds instead and tries the long connection again from time to time.
const POLL_MS = 2000, FIRST_MESSAGE_MS = 8000, RETRY_STREAM_MS = 5 * 60000;

const LOG_FRESH_MS = 20000;     // polling: only scores this recent get the full-screen animation
let stream = null, streamTimer = null, retryTimer = null, pollTimer = null, pollEtag = null, stopped = false;
const shownLogs = new Set();    // scores already announced, whichever way they arrived

function stopLive() {
    stopped = true;
    if (stream) stream.close();
    [streamTimer, retryTimer, pollTimer].forEach(clearTimeout);
}

function campDeleted() {
    stopLive();
    ConnectionStatus.show(false);
    showBoardMessage('<i data-lucide="trash-2"></i>', 'این مسابقه حذف شده است.');
}

function applyState(state) {
    ConnectionStatus.ok();
    latestState = state;
    if (window.DRAWBOARD) DRAWBOARD.update(latestState); // live team draw (before renderBoard sorts the teams)
    if (!isSplashing && !splashQueue.length) renderBoard(latestState);
    else if (splashQueue.length >= 3) renderBoard(structuredCopy(latestState)); // a long queue: the table does not wait for the animations
}

const structuredCopy = o => JSON.parse(JSON.stringify(o));

// { fields, removed, teams (only the changed ones), order } on top of the state we have.
function applyPatch(p) {
    if (!latestState) return;
    const teams = new Map((latestState.teams || []).map(t => [t.id, t]));
    p.teams.forEach(t => teams.set(t.id, t));
    const next = Object.assign({}, latestState, p.fields);
    p.removed.forEach(k => { delete next[k]; });
    next.teams = p.order.map(id => teams.get(id)).filter(Boolean);
    applyState(next);
}

function connectStream() {
    if (stopped) return;
    if (typeof EventSource !== 'function') { startPolling(); return; }
    let got = false;
    const es = stream = new EventSource(appPath('/api?action=stream&id=' + campId + (previewOnly ? '&preview=1' : '')));
    const giveUp = () => {
        clearTimeout(streamTimer);
        es.close();
        if (stream === es) stream = null;
        if (stopped) return;
        startPolling();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connectStream, RETRY_STREAM_MS);
    };
    clearTimeout(streamTimer);
    streamTimer = setTimeout(() => { if (!got) giveUp(); }, FIRST_MESSAGE_MS);
    es.onmessage = e => {
        got = true;
        clearTimeout(streamTimer);
        stopPolling();
        applyState(parseState(e.data));
    };
    es.addEventListener('patch', e => applyPatch(parseState(e.data)));
    es.addEventListener('ping', () => ConnectionStatus.ok());
    es.addEventListener('deleted', campDeleted);
    es.addEventListener('splash', e => queueSplash(parseState(e.data)));
    es.onerror = () => {
        ConnectionStatus.fail();
        // CLOSED: refused (too many boards, server restarting, streams switched off); the browser does not retry by itself.
        if (es.readyState === EventSource.CLOSED) giveUp();
        else if (!pollTimer) { clearTimeout(streamTimer); streamTimer = setTimeout(() => { if (es.readyState !== EventSource.OPEN) giveUp(); }, FIRST_MESSAGE_MS); }
    };
}

function stopPolling() { clearTimeout(pollTimer); pollTimer = null; }

function startPolling() { if (!pollTimer && !stopped) poll(); }

function poll() {
    let wait = POLL_MS;
    pollTimer = -1;
    fetch('/api?action=poll&id=' + campId).then(r => {
        if (r.status === 404) { campDeleted(); return null; }
        if (!r.ok) { wait = 1000 * Math.min(30, parseInt(r.headers.get('Retry-After'), 10) || 8); throw new Error('HTTP ' + r.status); }
        ConnectionStatus.ok();
        const etag = r.headers.get('ETag');
        if (etag && etag === pollEtag && latestState) return null;
        pollEtag = etag;
        return r.json();
    }).then(state => {
        if (!state || pollTimer === null) return;
        const first = !latestState;
        const fresh = [];
        (state.teams || []).forEach(t => (t.scoreLogs || []).forEach(l => {
            if (l.type !== 'instant' || shownLogs.has(l.id)) return;
            shownLogs.add(l.id);
            if (!first && !state.frozen && !l.chance && !l.round && Feat.now() - l.timestamp < LOG_FRESH_MS) fresh.push({ t, l });
        }));
        fresh.sort((a, b) => a.l.timestamp - b.l.timestamp).forEach(({ t, l }) => {
            shownLogs.delete(l.id);
            queueSplash({ teamId: t.id, delta: l.value, teamName: t.name, score: t.score, logId: l.id, user: l.user, tag: l.tag, image: t.image, happyImage: t.happyImage, sadImage: t.sadImage, teamColor: t.color }, true);
        });
        applyState(state);
        if (splashQueue.length && !isSplashing) runSplashQueue();
    }).catch(() => ConnectionStatus.fail())
      .finally(() => { if (pollTimer !== null && !stopped) pollTimer = setTimeout(poll, wait); });
}
