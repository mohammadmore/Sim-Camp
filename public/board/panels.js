// Rotating panels (trend, bracket, decisions) and their keys T, B and D.

// Rotating panels (shown for a while every minute when nothing else is on screen; T / B keys open them).
function availablePanels(data) {
    const list = [];
    if (Feat.shown(data, 'trendChart') && Feat.trendSeries(data).some(s => s.points.length >= 2)) list.push('trend');
    if (Feat.on(data, 'bracket') && Feat.shown(data, 'bracket') && data.bracket && data.bracket.rounds) list.push('bracket');
    if (Feat.on(data, 'decisions') && Feat.shown(data, 'decisions') && (data.rounds || []).some(r => r.revealed)) list.push('decisions');
    return list;
}

function panelHtml(kind, data) {
    const lang = data.numLang || 'fa';
    const name = id => esc(((data.teams || []).find(t => t.id === id) || {}).name || '—');
    if (kind === 'trend') return [L('نمودار روند امتیاز'), Feat.lineChart(Feat.trendSeries(data), { width: 1000, height: 460, lang })];
    if (kind === 'bracket') {
        const b = data.bracket;
        const color = id => safeColor(((data.teams || []).find(t => t.id === id) || {}).color, 'transparent');
        const cols = b.rounds.map((r, i) => {
            const final = i === b.rounds.length - 1;
            const head = final ? '<i data-lucide="trophy"></i> ' + esc(L('فینال')) : esc(L('دور')) + ' ' + formatNumber(i + 1, lang);
            return `<div class="br-col${final ? ' br-final' : ''}"><div class="br-head">${head}</div>` + r.matches.map(m => `
                    <div class="br-match">${['a', 'b'].map(k => m[k]
                ? `<div class="br-team ${m.winner && m.winner === m[k] ? 'win' : (m.winner ? 'lose' : '')}" style="--team:${color(m[k])}">${name(m[k])}</div>`
                : '<div class="br-team tbd">—</div>').join('')}</div>`).join('') + '</div>';
        }).join('');
        return [b.title || L('جدول حذفی'), `<div class="bracket">${cols}</div>`];
    }
    const r = [...(data.rounds || [])].reverse().find(x => x.revealed);
    const rows = r.options.map(o => {
        const teams = Object.entries(r.decisions || {}).filter(([, op]) => op === o.id).map(([tid]) => name(tid));
        return `<div class="dec-row"><b>${esc(o.label)}</b><span>${teams.length ? teams.join('، ') : '—'}</span></div>`;
    }).join('');
    return [L('تصمیم تیم‌ها') + ': ' + r.title, `<p class="dec-q">${esc(r.question || '')}</p>${rows}`];
}

let panelTimer = null, panelIndex = 0, lastPanelAt = Date.now();

function showPanel(kind, ms) {
    if (!latestState) return;
    const ov = document.getElementById('panelOverlay');
    const [title, body] = panelHtml(kind, latestState);
    ov.querySelector('.panel-title').textContent = title;
    ov.querySelector('.panel-body').innerHTML = body;
    ov.style.display = 'flex';
    clearTimeout(panelTimer);
    panelTimer = setTimeout(hidePanel, ms || 12000);
}

function hidePanel() { document.getElementById('panelOverlay').style.display = 'none'; lastPanelAt = Date.now(); }

setInterval(() => {
    if (!latestState || isSplashing || splashQueue.length || document.getElementById('panelOverlay').style.display !== 'none') return;
    const busy = ['announceOverlay', 'ceremonyOverlay', 'chanceOverlay'].some(id => document.getElementById(id).style.display !== 'none');
    if (busy || Date.now() - lastPanelAt < 50000) return;
    const list = availablePanels(latestState);
    if (!list.length) { lastPanelAt = Date.now(); return; }
    showPanel(list[panelIndex++ % list.length]);
}, 2000);

document.addEventListener('keydown', e => {
    if (!latestState || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    const want = (k === 't' || k === 'ف') ? 'trend' : (k === 'b' || k === 'ذ') ? 'bracket' : (k === 'd' || k === 'ی') ? 'decisions' : null;
    if (k === 'escape') hidePanel();
    if (want && availablePanels(latestState).includes(want)) showPanel(want, 30000);
});
