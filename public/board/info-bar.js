// Around the table: stages, timer, ticker, brand, and the marks next to team names. Each can be hidden per camp.

// Stage progress: closed (tiered) stages and the stage that is running now.
function renderStageStrip(data) {
    const strip = document.getElementById('stageStrip');
    const stages = Array.isArray(data.stages) ? data.stages : [];
    if (!stages.length) { strip.style.display = 'none'; return; }
    const closed = data.closedStages || {};
    const active = data.activeStageId;
    const activeStage = stages.find(st => st.id === active);
    const chips = stages.map((st, i) => {
        const cls = st.id === active ? 'active' : (closed[st.id] ? 'done' : '');
        const mark = st.id === active ? '▶' : (closed[st.id] ? '✓' : formatNumber(i + 1, data.numLang || 'fa'));
        return `<span class="stage-chip ${cls}"><span class="stage-chip-mark">${mark}</span>${esc(st.name)}</span>`;
    }).join('');
    const label = activeStage ? `<span class="stage-now">${esc(L('مرحله در حال اجرا'))}: <b>${esc(activeStage.name)}</b></span>` : '';
    const html = label + `<div class="stage-chips">${chips}</div>`;
    if (strip.dataset.html !== html) { strip.innerHTML = html; strip.dataset.html = html; }
    strip.style.display = '';
}

Feat.syncClock();
setInterval(Feat.syncClock, 5 * 60000);

// Info bar: stage timer, next stage of the schedule, hidden table, appeal under review.
function renderLiveBar(data) {
    const bar = document.getElementById('liveBar');
    const lang = data.numLang || 'fa';
    const parts = [];
    if (data.timer && Feat.shown(data, 'timer')) {
        const ms = Feat.timerRemaining(data.timer);
        parts.push(`<span class="live-timer ${ms < 60000 ? 'urgent' : ''} ${data.timer.running ? '' : 'paused'}"><i data-lucide="timer"></i> ${data.timer.label ? `<small>${esc(data.timer.label)}</small>` : ''}<b>${Feat.fmtClock(ms, lang)}</b>${data.timer.running ? '' : ' <i data-lucide="pause"></i>'}</span>`);
    }
    if (Feat.shown(data, 'schedule')) {
        const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
        const next = (data.stages || []).filter(st => st.startAt && st.id !== data.activeStageId)
            .map(st => ({ st, m: parseInt(st.startAt, 10) * 60 + parseInt(st.startAt.split(':')[1], 10) }))
            .filter(x => x.m >= nowMin).sort((a, b) => a.m - b.m)[0];
        if (next) parts.push(`<span class="live-next">${esc(L('مرحله بعد'))}: <b>${esc(next.st.name)}</b> <span dir="ltr">${formatNumber(next.st.startAt, lang)}</span></span>`);
    }
    // Frozen: the table stays on the scores of that moment; new points are not shown yet.
    if (data.frozen) parts.push(`<span class="live-frozen"><i data-lucide="eye-off"></i> ${esc(L('امتیازهای جدید فعلاً نمایش داده نمی‌شود'))}</span>`);
    if (Feat.shown(data, 'varBanner') && (data.varOpen || []).length) {
        const names = data.varOpen.map(a => ((data.teams || []).find(t => t.id === a.teamId) || {}).name).filter(Boolean);
        parts.push(`<span class="live-var"><i data-lucide="scale"></i> ${esc(L('بررسی اعتراض'))}: <b>${esc([...new Set(names)].join('، '))}</b></span>`);
    }
    const html = parts.join('');
    if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; }
    bar.style.display = parts.length ? '' : 'none';
}

setInterval(() => { if (latestState && latestState.timer) renderLiveBar(latestState); }, 500);

function renderTicker(data) {
    const bar = document.getElementById('tickerBar');
    const on = data.ticker && data.ticker.text && Feat.shown(data, 'ticker');
    bar.style.display = on ? '' : 'none';
    const el = document.getElementById('tickerText');
    if (on && el.textContent !== data.ticker.text) {
        el.textContent = data.ticker.text;
        el.style.animationDuration = Math.max(12, data.ticker.text.length * 0.28) + 's';
    }
}

// Client organisation branding: second logo, accent colour, background picture, sponsor line.
function applyBrand(data) {
    const b = (Feat.shown(data, 'brand') && data.brand) || {};
    const logo = document.getElementById('clientLogo');
    if (b.clientLogo) { if (logo.getAttribute('src') !== b.clientLogo) logo.src = b.clientLogo; logo.style.display = 'block'; } else logo.style.display = 'none';
    document.documentElement.style.setProperty('--brand-accent', b.accent ? safeColor(b.accent, '') : '');
    document.body.classList.toggle('has-brand-accent', !!b.accent);
    const bg = b.background ? 'url(' + JSON.stringify(safeUrl(b.background)) + ')' : '';
    if (document.body.dataset.bg !== bg) { document.body.dataset.bg = bg; document.body.style.backgroundImage = bg ? `linear-gradient(rgba(0,0,0,0.25), rgba(0,0,0,0.25)), ${bg}` : ''; document.body.classList.toggle('has-brand-bg', !!bg); }
    const sp = document.getElementById('sponsorLine');
    sp.innerHTML = b.sponsor ? `با حمایت <span translate="no">${esc(b.sponsor)}</span>` : '';
    sp.style.display = b.sponsor ? '' : 'none';
}

// Small extras next to a team name: group, captain, best player, budget and badges.
function teamExtrasHtml(team, data, badges, divRanks) {
    const lang = data.numLang || 'fa';
    const out = [];
    if (Feat.on(data, 'divisions') && Feat.shown(data, 'divisions') && team.division) {
        const d = (data.divisions || []).find(x => x.id === team.division);
        if (d) out.push(`<span class="tx-chip tx-div" title="${esc(L('گروه'))}">${esc(d.name)}${Feat.shown(data, 'ranks') && divRanks[team.id] ? `<span class="tx-rank">${formatNumber(divRanks[team.id], lang)}</span>` : ''}</span>`);
    }
    if (Feat.on(data, 'roles') && Feat.shown(data, 'roles')) {
        const c = Feat.captain(team);
        if (c) out.push(`<span class="tx-chip" title="${esc(L('کاپیتان'))}"><i data-lucide="medal"></i> ${esc(c.name)}</span>`);
    }
    if (Feat.on(data, 'individual') && Feat.shown(data, 'individual')) {
        const m = Feat.mvp(team);
        if (m) out.push(`<span class="tx-chip" title="${esc(L('بهترین بازیکن'))}"><i data-lucide="star"></i> ${esc(m.member.name)}</span>`);
    }
    if (Feat.on(data, 'budget') && Feat.shown(data, 'budget')) out.push(`<span class="tx-chip tx-budget" title="${esc(L('بودجه'))}"><i data-lucide="coins"></i> ${formatNumber(team.budget || 0, lang)}</span>`);
    if (Feat.shown(data, 'badges')) (badges[team.id] || []).forEach(b => out.push(`<span class="tx-badge" title="${esc(b.label)}">${b.icon}</span>`));
    return out.join('');
}
