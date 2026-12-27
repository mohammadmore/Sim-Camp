// The table of teams: order, ranks, sizes and columns.

function renderBoard(data) {
    I18N.campLang(data.uiLang, data);
    document.documentElement.dir = I18N.pageDir(data.dir);
    // Update Header
    if (data.title || data.orgName) {
        const org = data.orgName ? data.orgName + ' - ' : '';
        const title = data.title || '';
        document.getElementById('campTitleText').innerText = title;
        document.title = (title || 'اسکوربورد');
    }
    const logoEl = document.getElementById('orgLogo');
    const bgLogoEl = document.getElementById('bgLogo');
    if (data.logo) {
        logoEl.src = data.logo;
        logoEl.style.display = 'block';
        if (bgLogoEl) {
            bgLogoEl.style.webkitMaskImage = 'none';
            bgLogoEl.style.maskImage = 'none';
            bgLogoEl.style.backdropFilter = 'none';
            bgLogoEl.style.webkitBackdropFilter = 'none';
            bgLogoEl.style.boxShadow = 'none';
            bgLogoEl.style.backgroundImage = 'url(' + JSON.stringify(safeUrl(data.logo)) + ')';
            bgLogoEl.style.backgroundSize = 'contain';
            bgLogoEl.style.backgroundRepeat = 'no-repeat';
            bgLogoEl.style.backgroundPosition = 'center';
            bgLogoEl.style.backgroundColor = 'transparent';
            bgLogoEl.style.opacity = '0.15';
            bgLogoEl.style.display = 'block';
        }
    } else {
        logoEl.style.display = 'none';
        if (bgLogoEl) {
            bgLogoEl.style.display = 'none';
        }
    }

    renderStageStrip(data);
    handleAnnouncement(data);
    renderLiveBar(data);
    renderTicker(data);
    applyBrand(data);
    handleCeremony(data);
    handleChance(data);

    if (!data.teams || data.teams.length === 0) {
        showBoardMessage('⏳', 'هنوز تیمی برای این مسابقه تعریف نشده است.<br><small>به محض ثبت تیم‌ها، جدول اینجا نمایش داده می‌شود.</small>');
        return;
    }
    hideBoardMessage();

    const lang = data.numLang || 'fa';
    // With ranks hidden the teams keep their own order: the board shows scores, not a race.
    const showRanks = Feat.shown(data, 'ranks');
    const sortedTeams = showRanks ? [...data.teams].sort((a, b) => b.score - a.score) : [...data.teams];
    const badges = Feat.badges(data);
    const divRanks = Feat.divisionRanks(data);
    // Standard competition ranking: equal scores share a rank (1, 1, 3 …).
    const ranks = {};
    sortedTeams.forEach((t, i) => {
        ranks[t.id] = (i > 0 && t.score === sortedTeams[i - 1].score) ? ranks[sortedTeams[i - 1].id] : i + 1;
    });
    const hadScores = Object.values(previousScores).some(v => v !== 0);
    const started = sortedTeams.some(t => t.score !== 0); // before the first score nobody has a rank
    // Medals only once a team actually has points.
    const hasMedal = t => ranks[t.id] <= 3 && t.score > 0;

    // Dynamic Sizing
    const narrow = window.innerWidth < 640;
    const headerHeight = document.getElementById('boardHeader').offsetHeight;
    const stripEl = document.getElementById('stageStrip');
    const stripHeight = [stripEl, document.getElementById('liveBar'), document.getElementById('tickerBar'), document.getElementById('sponsorLine')]
        .reduce((h, el) => h + (el && el.style.display !== 'none' ? el.offsetHeight + 10 : 0), 0);
    const footerEl = document.querySelector('.asva-footer');
    const footerHeight = footerEl ? footerEl.offsetHeight + 24 : 24;
    const availableHeight = window.innerHeight - headerHeight - stripHeight - footerHeight - 36;
    const numTeams = sortedTeams.length;
    const useTwoColumns = numTeams > 12 && !narrow;
    const numRows = useTwoColumns ? Math.ceil(numTeams / 2) : numTeams;
    // Calculate best row height
    // Phones scroll, so rows keep room for a two-line name.
    let ROW_HEIGHT = Math.max(narrow ? 64 : 30, Math.min(200, Math.floor(availableHeight / numRows)));
    const innerHeight = Math.max(10, ROW_HEIGHT - (ROW_HEIGHT > 40 ? 10 : 4)); // margin bottom
    const rowWidth = useTwoColumns ? board.clientWidth / 2 : board.clientWidth;
    const padV = Math.max(2, innerHeight * 0.1);
    // On phones, sizes follow the width so long names stay readable.
    let nameFont = Math.max(14, Math.min(innerHeight * 0.5, rowWidth / (narrow ? 16 : 20)));
    // A long name may wrap onto a second line only when two lines fit inside the row.
    if (narrow) nameFont = Math.max(14, Math.min(nameFont, (innerHeight - 2 * padV) / 2.5));
    const nameWrap = (innerHeight - 2 * padV) >= nameFont * 2.45;
    const scoreFont = Math.max(16, Math.min(innerHeight * 0.62, rowWidth / 9));
    const paddingStart = narrow ? Math.max(30, Math.min(ROW_HEIGHT * 0.55, 44)) : Math.max(30, Math.min(96, ROW_HEIGHT * (useTwoColumns ? 0.5 : 0.8)));
    const medalW = Math.max(18, Math.min(ROW_HEIGHT * 0.5, paddingStart - 6));

    sortedTeams.forEach((team, index) => {
        const teamKey = team.id;
        let row = document.getElementById('team-' + teamKey);
        
        if (!row) {
            row = document.createElement('div');
            row.id = 'team-' + teamKey;
            row.className = 'board-row';
            row.innerHTML = `
                        <div class="team-row" style="position: relative; border-inline-start: 12px solid ${safeColor(team.color, '#fff')};">
                            <div class="rank-number" style="position: absolute; display: flex; justify-content: center; align-items: center; transition: opacity 0.5s; font-weight: 800; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,0.6);"></div>
                            <div class="name-container" style="display: flex; align-items: center; min-width: 0;">
                                <div class="team-color-indicator" style="border-radius: 50%; flex-shrink: 0;"></div>
                                <h2 class="team-name" style="margin: 0; min-width: 0;">${esc(team.name)}</h2>
                                <span class="team-extras"></span>
                            </div>
                            <div class="score-wrap">
                                <span class="rank-change" aria-hidden="true"></span>
                                <h2 class="score-val" dir="ltr" style="margin: 0; font-variant-numeric: tabular-nums;">${formatNumber(team.score, lang)}</h2>
                            </div>
                        </div>
                    `;
            board.appendChild(row);
        }
        
        // Update content and dynamic styling
        const tr = row.querySelector('.team-row');
        tr.style.height = innerHeight + 'px';
        tr.style.padding = padV + 'px ' + Math.max(5, Math.min(innerHeight * 0.2, 28)) + 'px';
        tr.style.borderInlineStartColor = safeColor(team.color, '#fff');
        // The team colour, dark enough for white text in the light theme.
        tr.style.backgroundColor = document.documentElement.getAttribute('data-theme') === 'dark' ? hexToRgba(safeColor(team.color, '#ffffff'), 0.45) : rowTint(team.color);

        const indicator = row.querySelector('.team-color-indicator');
        indicator.style.background = safeColor(team.color, '#fff');
        indicator.style.boxShadow = `0 0 10px ${safeColor(team.color, '#fff')}`;
        
        // Scale indicator
        const indicatorSize = Math.max(10, Math.min(ROW_HEIGHT * 0.25, narrow ? 14 : 999));
        indicator.style.width = indicatorSize + 'px';
        indicator.style.height = indicatorSize + 'px';
        
        // Adjust border width
        const borderW = Math.max(4, Math.min(ROW_HEIGHT * 0.1, narrow ? 6 : 999));
        tr.style.borderInlineStartWidth = borderW + 'px';
        
        const nameContainer = tr.querySelector('.name-container');
        nameContainer.style.paddingInlineStart = paddingStart + 'px';
        nameContainer.style.gap = Math.max(5, Math.min(ROW_HEIGHT * 0.15, narrow ? 8 : 999)) + 'px';
        
        const nameEl = row.querySelector('.team-name');
        nameEl.innerText = team.name;
        nameEl.title = team.name;
        nameEl.style.fontSize = nameFont + 'px';
        nameEl.classList.toggle('team-name-wrap', nameWrap);
        const extrasEl = row.querySelector('.team-extras');
        const extras = teamExtrasHtml(team, data, badges, divRanks);
        if (extrasEl.dataset.html !== extras) { extrasEl.innerHTML = extras; extrasEl.dataset.html = extras; }
        extrasEl.style.fontSize = Math.max(narrow ? 12 : 13, Math.min(nameFont * 0.55, 24)) + 'px';

        const scoreEl = row.querySelector('.score-val');
        scoreEl.style.fontSize = scoreFont + 'px';
        
        // Analog Score Update
        const oldScore = previousScores[teamKey];
        if (oldScore !== undefined && oldScore !== team.score) {
            animateValue(scoreEl, oldScore, team.score, 1000, lang);
        } else if (oldScore === undefined) {
            scoreEl.innerText = formatNumber(team.score, lang);
        }
        previousScores[teamKey] = team.score;

        // Rank change arrow (shown for a few seconds after a team moves)
        const rank = ranks[teamKey];
        const prevRank = previousRanks[teamKey];
        const arrow = row.querySelector('.rank-change');
        if (showRanks && prevRank !== undefined && prevRank !== rank && (hadScores || rank < prevRank)) { // the very first score moves nobody down
            const up = rank < prevRank;
            arrow.textContent = (up ? '▲ ' : '▼ ') + formatNumber(Math.abs(prevRank - rank), lang);
            arrow.className = 'rank-change show ' + (up ? 'up' : 'down');
            arrow.style.fontSize = Math.max(12, scoreFont * 0.38) + 'px';
            clearTimeout(arrow._t);
            arrow._t = setTimeout(() => { arrow.className = 'rank-change'; }, 8000);
        }
        previousRanks[teamKey] = rank;

        // FLIP Animation & Layout Logic
        if (useTwoColumns) {
            // First column 1…n/2, second column the rest: ranks read from top to bottom.
            const colIdx = index >= numRows ? 1 : 0;
            const rowIdx = index - colIdx * numRows;
            row.style.top = `${rowIdx * ROW_HEIGHT}px`;
            
            row.style.width = 'calc(50% - 10px)';
            row.style.insetInlineStart = colIdx === 0 ? '0' : 'calc(50% + 10px)';
        } else {
            row.style.width = '100%';
            row.style.insetInlineStart = '0';
            row.style.top = `${index * ROW_HEIGHT}px`;
        }

        // Rank slot: a medal for ranks 1-3 (shared on ties), otherwise the rank number.
        const rankEl = row.querySelector('.rank-number');
        rankEl.style.width = medalW + 'px';
        rankEl.style.height = medalW + 'px';
        rankEl.style.insetInlineStart = (borderW + (paddingStart - medalW) / 2) + 'px';
        rankEl.style.top = '50%';
        rankEl.style.transform = 'translateY(-50%)';
        const medalKey = hasMedal(team) ? 'medal-' + rank : (started ? 'rank-' + rank + lang : 'none');
        if (rankEl.dataset.key !== medalKey) {
            rankEl.dataset.key = medalKey;
            if (hasMedal(team)) {
                rankEl.innerHTML = document.getElementById('medal-' + rank).innerHTML;
                rankEl.setAttribute('role', 'img');
                rankEl.setAttribute('aria-label', 'رتبه ' + rank);
                rankEl.classList.add('has-medal');
            } else {
                rankEl.textContent = started ? formatNumber(rank, lang) : '–';
                rankEl.removeAttribute('role');
                rankEl.removeAttribute('aria-label');
                rankEl.classList.remove('has-medal');
            }
        }
        rankEl.style.fontSize = (hasMedal(team) ? medalW : Math.max(12, Math.min(ROW_HEIGHT * 0.35, medalW))) + 'px';
        rankEl.style.opacity = '1';
        rankEl.style.display = showRanks ? 'flex' : 'none';
    });

    board.style.height = `${numRows * ROW_HEIGHT}px`;
    
    // Cleanup deleted teams
    const existingIds = new Set(sortedTeams.map(t => 'team-' + t.id));
    Array.from(board.children).forEach(child => {
        if (child.id.startsWith('team-') && !existingIds.has(child.id)) {
            child.style.opacity = '0';
            setTimeout(() => child.remove(), 1000);
        }
    });
}

let resizeTimeout;

window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
        if (latestState) {
            renderBoard(stateBeforePending());
        }
    }, 300);
});
