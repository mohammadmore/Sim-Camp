// Table of every judge's score in every stage, with CSV export.

let currentBreakdownStageFilter = 'all';

function openJudgesBreakdownModal(defaultStageId) {
    if (defaultStageId) currentBreakdownStageFilter = defaultStageId;
    else currentBreakdownStageFilter = 'all';

    renderJudgesBreakdownTable();
    document.getElementById('judgesBreakdownModal').style.display = 'flex';
}

function closeJudgesBreakdownModal() {
    document.getElementById('judgesBreakdownModal').style.display = 'none';
}

let breakdownSortMode = 'normal'; // 'normal' | 'ranked'

function setBreakdownSortMode(mode) {
    breakdownSortMode = mode;
    const normBtn = document.getElementById('breakdownSortNormalBtn');
    const rankBtn = document.getElementById('breakdownSortRankedBtn');
    if (normBtn) normBtn.classList.toggle('active', mode === 'normal');
    if (rankBtn) rankBtn.classList.toggle('active', mode === 'ranked');
    renderJudgesBreakdownTable();
}

function setBreakdownStageFilter(stageId) {
    currentBreakdownStageFilter = stageId;
    renderJudgesBreakdownTable();
}

function renderJudgesBreakdownTable() {
    const filtersContainer = document.getElementById('breakdownStageFilters');
    const tableWrapper = document.getElementById('breakdownTableWrapper');
    if (!tableWrapper) return;

    const activeStage = (currentBreakdownStageFilter !== 'all') ? currentStages.find(s => s.id === currentBreakdownStageFilter) : null;
    const stageCriteria = activeStage ? getStageCriteria(activeStage) : null;

    // Update stage criteria info in breakdown modal
    const infoEl = document.getElementById('breakdownStageInfo');
    if (infoEl) {
        if (activeStage) {
            infoEl.innerHTML = `
                    <span class="stage-unit-chip ${stageCriteria.unit === 'time' ? (stageCriteria.timeOrder === 'asc' ? 'time-speed' : 'time-endurance') : 'points'}">
                        <i data-lucide="${stageCriteria.icon}" style="width: 14px; height: 14px;"></i>
                        <span>${stageCriteria.badgeText}</span>
                    </span>
                    <span style="font-size: 13px; opacity: 0.9; font-weight: 600;">${stageCriteria.descText}</span>
                `;
        } else {
            infoEl.innerHTML = `
                    <span style="font-size: 14px; font-weight: 700; color: var(--text-color);"><i data-lucide="layers" style="width: 14px; height: 14px; vertical-align: middle;"></i> کارنامه تجمیعی تمام مراحل مسابقه</span>
                `;
        }
    }

    // 1. Render Stage Filter Pills
    let filterHtml = `
            <button type="button" class="fj-stage-pill ${currentBreakdownStageFilter === 'all' ? 'active' : ''}" onclick="setBreakdownStageFilter('all')">
                <i data-lucide="layout" style="width: 14px; height: 14px;"></i>
                <span>تمام مراحل (جمع کل داوری)</span>
            </button>
        `;
    (currentStages || []).forEach(stage => {
        const stCrit = getStageCriteria(stage);
        const iconSymbol = stCrit.unit === 'time' ? (stCrit.timeOrder === 'asc' ? '<i data-lucide="zap"></i>' : '<i data-lucide="hourglass"></i>') : '<i data-lucide="target"></i>';
        filterHtml += `
                <button type="button" class="fj-stage-pill ${currentBreakdownStageFilter === stage.id ? 'active' : ''}" onclick="setBreakdownStageFilter('${stage.id}')" title="${stCrit.descText}">
                    <span style="font-size: 13px;">${iconSymbol}</span>
                    <span>${esc(stage.name)}</span>
                </button>
            `;
    });
    if (filtersContainer) filtersContainer.innerHTML = filterHtml;

    // 2. Discover all unique judges who participated
    const judgesMap = {};
    currentTeams.forEach(team => {
        if (team.judgeStageScores) {
            for (const sId in team.judgeStageScores) {
                if (currentBreakdownStageFilter !== 'all' && sId !== currentBreakdownStageFilter) continue;
                const jObj = team.judgeStageScores[sId];
                if (jObj && typeof jObj === 'object') {
                    for (const jk in jObj) {
                        const entry = jObj[jk];
                        if (entry) {
                            judgesMap[jk] = {
                                key: jk,
                                name: entry.judgeName || jk,
                                role: entry.judgeRole || 'referee',
                                photo: entry.judgePhoto || ''
                            };
                        }
                    }
                }
            }
        }
    });

    const judgesList = Object.values(judgesMap);

    // 3. Prepare display teams (normal or ranked by stage unit / total score)
    let displayTeams = [];
    if (breakdownSortMode === 'ranked') {
        if (activeStage) {
            displayTeams = getRankedTeamsForStage(currentTeams, activeStage);
        } else {
            const list = [...currentTeams].map(t => ({ team: t, val: t.score, hasRecord: true }));
            list.sort((a, b) => b.val - a.val);
            let currentRank = 1;
            for (let i = 0; i < list.length; i++) {
                if (i > 0 && list[i].val === list[i - 1].val) list[i].rank = list[i - 1].rank;
                else list[i].rank = currentRank;
                currentRank++;
            }
            displayTeams = list;
        }
    } else {
        displayTeams = currentTeams.map((t, idx) => ({ team: t, val: 0, hasRecord: true, rank: idx + 1 }));
    }

    // Build Table
    let tableHtml = `<table class="breakdown-table"><thead><tr>`;
    tableHtml += `<th style="width: 70px;">${breakdownSortMode === 'ranked' ? 'رتبه' : '#'}</th>`;
    tableHtml += `<th style="text-align: right; min-width: 160px;">نام تیم</th>`;

    // Each Judge column
    if (judgesList.length === 0) {
        tableHtml += `<th>داوران مسابقه</th>`;
    } else {
        judgesList.forEach(j => {
            const roleBadge = j.role === 'head_referee' ? 'سرداور' : 'داور';
            const photoImg = j.photo ? `<img src="${esc(safeUrl(j.photo))}" class="breakdown-judge-avatar" alt="${esc(j.name)}">` : '';
            tableHtml += `
                    <th>
                        <div class="breakdown-judge-header">
                            ${photoImg}
                            <span style="font-weight: bold; font-size: 14px;">${esc(j.name)}</span>
                            <span style="font-size: 13px; opacity: 0.75; background: rgba(255,255,255,0.1); padding: 1px 6px; border-radius: 8px;">${roleBadge}</span>
                        </div>
                    </th>
                `;
        });
    }

    const sumColTitle = activeStage ? `مجموع سهم داوران (${stageCriteria.unitLabel})` : 'مجموع سهم همه داوران';
    tableHtml += `<th style="background: rgba(37,99,235,0.25); color: var(--tx-blue); font-weight: 800;">${sumColTitle}</th>`;
    tableHtml += `<th style="min-width: 100px;">امتیاز کل تیم</th>`;
    tableHtml += `</tr></thead><tbody>`;

    displayTeams.forEach((item, idx) => {
        const team = item.team;
        tableHtml += `<tr>`;
        if (breakdownSortMode === 'ranked') {
            tableHtml += `<td>${getRankBadgeHtml(item.rank)}</td>`;
        } else {
            tableHtml += `<td style="opacity: 0.7;">${idx + 1}</td>`;
        }
        tableHtml += `
                <td style="text-align: right;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="width: 14px; height: 14px; border-radius: 50%; background: ${safeColor(team.color, '#fff')}; flex-shrink: 0;"></div>
                        <strong style="font-size: 14px;">${esc(team.name)}</strong>
                    </div>
                </td>
            `;

        let teamJudgesSum = 0;

        if (judgesList.length === 0) {
            tableHtml += `<td style="opacity: 0.5;">هنوز داوری سهمی ثبت نکرده است</td>`;
        } else {
            judgesList.forEach(j => {
                let score = 0;
                let has = false;
                if (team.judgeStageScores) {
                    if (currentBreakdownStageFilter === 'all') {
                        for (const sId in team.judgeStageScores) {
                            if (team.judgeStageScores[sId] && team.judgeStageScores[sId][j.key]) {
                                score += (parseInt(team.judgeStageScores[sId][j.key].score) || 0);
                                has = true;
                            }
                        }
                    } else {
                        if (team.judgeStageScores[currentBreakdownStageFilter] && team.judgeStageScores[currentBreakdownStageFilter][j.key]) {
                            score = parseInt(team.judgeStageScores[currentBreakdownStageFilter][j.key].score) || 0;
                            has = true;
                        }
                    }
                }
                if (has) teamJudgesSum += score;
                const unitSuffix = (activeStage && has) ? ` <small style="opacity:0.7;">${stageCriteria.unitLabel}</small>` : '';
                tableHtml += `<td>${has ? `<span class="breakdown-judge-pill">${fmtNum(score, currentNumLang)}${unitSuffix}</span>` : '<span style="opacity:0.35;">—</span>'}</td>`;
            });
        }

        // Sum of all judges for this stage / all stages
        if (judgesList.length === 0) {
            if (currentBreakdownStageFilter === 'all') {
                for (const s in team.stageScores) teamJudgesSum += scoreNum(team.stageScores[s]);
            } else {
                teamJudgesSum = team.stageScores ? scoreNum(team.stageScores[currentBreakdownStageFilter]) : 0;
            }
        }

        const sumUnitSuffix = activeStage ? ` <small style="opacity:0.8;">${stageCriteria.unitLabel}</small>` : '';
        tableHtml += `<td><span class="breakdown-sum-pill">${fmtNum(teamJudgesSum, currentNumLang)}${sumUnitSuffix}</span></td>`;
        tableHtml += `<td><strong style="font-size: 16px; color: var(--text-color);">${fmtNum(team.score, currentNumLang)}</strong></td>`;
        tableHtml += `</tr>`;
    });

    tableHtml += `</tbody></table>`;
    tableWrapper.innerHTML = tableHtml;
    if (typeof refreshIcons === 'function') refreshIcons();
}

function exportJudgesBreakdownToCsv() {
    let csv = '\uFEFF' + I18N.t('شناسه,نام تیم,مرحله,داور,امتیاز داور,مجموع داوران این مرحله,امتیاز کل تیم') + '\n';
    currentTeams.forEach(team => {
        (currentStages || []).forEach(stage => {
            const jMap = (team.judgeStageScores && team.judgeStageScores[stage.id]) ? team.judgeStageScores[stage.id] : {};
            const jKeys = Object.keys(jMap);
            let sSum = team.stageScores ? scoreNum(team.stageScores[stage.id]) : 0;
            if (jKeys.length === 0) {
                csv += [team.id, team.name, stage.name, '—', 0, sSum, team.score].map(csvCell).join(',') + '\n';
            } else {
                jKeys.forEach(jk => {
                    const entry = jMap[jk];
                    csv += [team.id, team.name, stage.name, entry.judgeName || jk, entry.score || 0, sSum, team.score].map(csvCell).join(',') + '\n';
                });
            }
        });
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `judges_breakdown_${campId || 'camp'}.csv`;
    link.click();
}
