// Show moments: countdown and final results, awards ceremony, chance cards.

// Final results: short countdown, then a podium (ties share a step).
let announcedAt = null;

let countdownTimer = null;

function handleAnnouncement(data) {
    const ov = document.getElementById('announceOverlay');
    const a = data.announcement;
    if (!a || !a.active) {
        ov.style.display = 'none';
        announcedAt = null;
        clearInterval(countdownTimer);
        return;
    }
    if (announcedAt === a.at) { renderPodium(data); return; }
    announcedAt = a.at;
    ov.style.display = 'flex';
    const cd = document.getElementById('announceCountdown');
    const podium = document.getElementById('announcePodium');
    const reveal = () => {
        cd.style.display = 'none';
        podium.style.display = 'flex';
        renderPodium(data);
        if (typeof confetti === 'function' && !reducedMotion() && Feat.shown(data, 'confetti')) {
            confetti({ particleCount: 220, spread: 120, origin: { y: 0.6 } });
            setTimeout(() => confetti({ particleCount: 150, spread: 160, origin: { y: 0.4 } }), 700);
        }
        try { playSound('success'); } catch (e) { /* audio locked */ }
    };
    clearInterval(countdownTimer);
    // Boards opened later skip the countdown and show the podium straight away.
    if (Date.now() - a.at > 15000) { reveal(); return; }
    let n = 5;
    podium.style.display = 'none';
    cd.style.display = 'flex';
    cd.textContent = formatNumber(n, data.numLang || 'fa');
    countdownTimer = setInterval(() => {
        n--;
        if (n <= 0) { clearInterval(countdownTimer); reveal(); return; }
        cd.textContent = formatNumber(n, data.numLang || 'fa');
        cd.classList.remove('pulse'); void cd.offsetWidth; cd.classList.add('pulse');
    }, 1000);
}

function renderPodium(data) {
    const lang = data.numLang || 'fa';
    const teams = [...(data.teams || [])].sort((a, b) => b.score - a.score);
    // Places 1 to 3. Tied teams each get their own step of the same height; a very large tie shares one step.
    const ranks = Feat.rankMap(teams);
    const places = teams.filter(t => ranks[t.id] <= 3);
    const many = places.length > 5;
    const steps = many
        ? [1, 2, 3].map(rank => ({ rank, teams: places.filter(t => ranks[t.id] === rank) })).filter(g => g.teams.length)
        : places.map(t => ({ rank: ranks[t.id], teams: [t] }));
    // First place in the middle, the rest alternate to its sides.
    const order = [];
    steps.forEach((g, i) => { if (i % 2) order.unshift(g); else order.push(g); });
    const SHOWN = many ? 4 : 5;
    const html = order.map(g => `
                <div class="podium-step podium-rank-${g.rank}">
                    <div class="podium-medal">${document.getElementById('medal-' + g.rank).innerHTML}</div>
                    ${g.teams.slice(0, SHOWN).map(t => `<div class="podium-team" style="border-color: ${safeColor(t.color, '#fff')}">${esc(t.name)}</div>`).join('')}
                    ${g.teams.length > SHOWN ? `<div class="podium-more" dir="ltr">+${formatNumber(g.teams.length - SHOWN, lang)}</div>` : ''}
                    <div class="podium-score">${formatNumber(g.teams[0].score, lang)} ${esc(L('امتیاز'))}</div>
                    <div class="podium-block">${formatNumber(g.rank, lang)}</div>
                </div>`).join('');
    document.getElementById('announceTitleText').textContent = L('نتایج نهایی');
    const box = document.getElementById('announceSteps');
    box.classList.toggle('podium-many', many);
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// Award ceremony: from the last place up to the champion, one step per click of the operator.
let ceremonyShown = -1;

function handleCeremony(data) {
    const ov = document.getElementById('ceremonyOverlay');
    const c = data.ceremony;
    if (!c || !c.active) { ov.style.display = 'none'; ceremonyShown = -1; return; }
    ov.style.display = 'flex';
    const lang = data.numLang || 'fa';
    const sorted = [...(data.teams || [])].sort((a, b) => b.score - a.score);
    const ranks = Feat.rankMap(sorted);
    const total = sorted.length;
    const shown = sorted.slice(Math.max(0, total - c.revealed));
    ov.querySelector('.ceremony-title').innerHTML = '<i data-lucide="trophy"></i> ' + esc(L('مراسم اهدای جوایز'));
    const cur = shown[0];
    const medal = r => (r <= 3 ? document.getElementById('medal-' + r).innerHTML : `<span class="cer-rank">${formatNumber(r, lang)}</span>`);
    document.getElementById('ceremonyCurrent').innerHTML = cur
        ? `<div class="cer-card" style="--team:${safeColor(cur.color, '#3b82f6')}"><div class="cer-medal">${medal(ranks[cur.id])}</div><div class="cer-name">${esc(cur.name)}</div><div class="cer-score">${formatNumber(cur.score, lang)} ${esc(L('امتیاز'))}</div></div>`
        : `<div class="cer-wait">${esc(data.title || '')}</div>`;
    document.getElementById('ceremonyList').innerHTML = shown.slice(1).map(t =>
        `<div class="cer-row" style="--team:${safeColor(t.color, '#3b82f6')}"><span class="cer-r">${formatNumber(ranks[t.id], lang)}</span><span class="cer-n">${esc(t.name)}</span><span class="cer-s">${formatNumber(t.score, lang)}<small>${esc(L('امتیاز'))}</small></span></div>`).join('');
    if (c.revealed !== ceremonyShown) {
        if (ceremonyShown >= 0 && c.revealed > ceremonyShown && cur) {
            const card = document.querySelector('#ceremonyCurrent .cer-card');
            if (card) card.classList.add('pop');
            if (ranks[cur.id] === 1) { triggerConfetti(); setTimeout(triggerConfetti, 900); playSuccessChime(); } else playSound('success');
        }
        ceremonyShown = c.revealed;
    }
}

// Chance card: flips open on every board for a few seconds.
let chanceSeen = null;

function handleChance(data) {
    const ch = data.lastChance;
    if (!ch || ch.id === chanceSeen) return;
    const first = chanceSeen === null;
    chanceSeen = ch.id;
    if (first && Feat.now() - ch.at > 30000) return; // an old card when the board opens
    if (!Feat.shown(data, 'chanceCards')) return;
    const lang = data.numLang || 'fa';
    const ov = document.getElementById('chanceOverlay');
    const names = (data.teams || []).filter(t => (ch.teamIds || []).includes(t.id)).map(t => t.name);
    ov.querySelector('.chance-kicker').innerHTML = '<i data-lucide="gift"></i> ' + esc(L('کارت شانس'));
    ov.querySelector('.chance-title').textContent = ch.title;
    ov.querySelector('.chance-text').textContent = ch.text || '';
    const eff = [];
    const pill = (n, label) => `<span class="ch-pill"><bdi dir="ltr">${n > 0 ? '+' : '−'}${formatNumber(Math.abs(n), lang)}</bdi> ${esc(L(label))}</span>`;
    if (ch.points) eff.push(pill(ch.points, 'امتیاز'));
    if (ch.budget) eff.push(pill(ch.budget, 'بودجه'));
    if (names.length && names.length < (data.teams || []).length) eff.push(`<span class="ch-teams">${esc(names.join('، '))}</span>`);
    ov.querySelector('.chance-effect').innerHTML = eff.join('');
    ov.style.display = 'flex';
    ov.classList.remove('flip'); void ov.offsetWidth; ov.classList.add('flip');
    playSound('success');
    clearTimeout(ov._t);
    ov._t = setTimeout(() => { ov.style.display = 'none'; }, 8000);
}
