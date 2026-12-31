// Stage rules without any screen: units, whose score counts, did-not-finish, ranks.

// Judge entries of one team/stage, oldest first (rule 1: the first recorded time counts).
function sortedJudgeEntries(team, stageId) {
    const all = (team.judgeStageScores && team.judgeStageScores[stageId]) || {}, map = {};
    // A changed mark that waits for approval: the approved one before it counts.
    Object.keys(all).forEach(k => { map[k] = all[k] && all[k].pending && all[k].prev ? all[k].prev : all[k]; });
    return Object.keys(map)
        .filter(k => !(map[k] && map[k].pending)) // waits for approval: does not count yet
        .map(k => (map[k] && typeof map[k] === 'object') ? Object.assign({ judgeKey: k }, map[k]) : { judgeKey: k, score: map[k], timestamp: 0 })
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
}

// The same map without marks that wait for approval.
function acceptedMarks(team) {
    const out = {};
    Object.keys(team.judgeStageScores || {}).forEach(sid => { out[sid] = Object.fromEntries(sortedJudgeEntries(team, sid).map(e => [e.judgeKey, e])); });
    return out;
}

// A manual correction by the operator / head referee replaces the judges' values.
function relevantJudgeEntries(team, stageId) {
    const entries = sortedJudgeEntries(team, stageId);
    const override = entries.find(e => e.judgeKey === '__override__');
    return override ? [override] : entries;
}

function getStageCriteria(stage) {
    const multiplier = (stage && stage.multiplier !== undefined && !isNaN(parseFloat(stage.multiplier)) && parseFloat(stage.multiplier) > 0) ? parseFloat(stage.multiplier) : 1;
    if (!stage) return { unit: 'points', timeOrder: 'desc', unitLabel: 'امتیاز', badgeText: 'امتیاز', descText: 'بیشترین امتیاز ارزش بیشتری دارد', icon: 'award', color: '#8b5cf6', multiplier: 1 };
    const unit = stage.unit || 'points';
    const timeOrder = stage.timeOrder || (unit === 'time' ? 'asc' : 'desc');
    if (unit === 'time') {
        if (timeOrder === 'asc') {
            return {
                unit: 'time',
                timeOrder: 'asc',
                unitLabel: 'ثانیه',
                badgeText: 'زمان - سرعت عمل',
                descText: 'معیار سرعت عمل: زمان کمتر ارزش بیشتری دارد (رده‌بندی از کمترین به بیشترین)',
                icon: 'zap',
                color: '#10b981',
                multiplier
            };
        } else {
            return {
                unit: 'time',
                timeOrder: 'desc',
                unitLabel: 'ثانیه',
                badgeText: 'زمان - استقامت',
                descText: 'معیار استقامت: زمان بیشتر ارزش بیشتری دارد (رده‌بندی از بیشترین به کمترین)',
                icon: 'hourglass',
                color: '#06b6d4',
                multiplier
            };
        }
    }
    return {
        unit: 'points',
        timeOrder: 'desc',
        unitLabel: 'امتیاز',
        badgeText: 'امتیاز',
        descText: 'معیار امتیاز: بیشترین امتیاز ارزش بیشتری دارد (رده‌بندی از بیشترین به کمترین)',
        icon: 'award',
        color: '#8b5cf6',
        multiplier
    };
}

// Points of this stage come from the rank of the time (the server calculates them after every record).
function isRankedTimeStage(stage) {
    return currentTimeScoring === 'rank' && currentCampType !== 'tiered' && getStageCriteria(stage).unit === 'time';
}

// "500، 400، ..." with the stage's multiplier.
function rankPointsText(stage) {
    return currentTieredPointsLadder.map(x => faN(Math.round(x * getStageCriteria(stage).multiplier))).join('، ');
}

function isTeamStageDnf(team, stageId) {
    if (!team) return false;
    if (team.judgeStageScores && team.judgeStageScores[stageId]) {
        const jEntries = relevantJudgeEntries(team, stageId);
        for (const j of jEntries) {
            if (j.dnf || j.score === '-' || j.score === 'dnf' || j.score === 'DNF') return true;
        }
    }
    if (team.stageScores && (team.stageScores[stageId] === '-' || team.stageScores[stageId] === 'dnf')) return true;
    return false;
}

function getTeamStageValue(team, stageId, isTimeStage = false) {
    if (!team) return 0;
    if (team.judgeStageScores && team.judgeStageScores[stageId]) {
        const jEntries = relevantJudgeEntries(team, stageId);
        if (jEntries.length > 0) {
            if (isTimeStage) {
                // قانون ۱: اولین داوری که زمان معتبر ثبت کرده
                const validTimes = jEntries.map(j => parseFloat(j.score)).filter(v => !isNaN(v));
                if (validTimes.length > 0) return validTimes[0];
            } else {
                return jEntries.reduce((sum, j) => sum + (parseFloat(j.score) || 0), 0);
            }
        }
    }
    if (team.stageScores && team.stageScores[stageId] !== undefined) {
        return parseFloat(team.stageScores[stageId]) || 0;
    }
    return 0;
}

function hasTeamStageRecord(team, stageId) {
    if (!team) return false;
    if (team.judgeStageScores && team.judgeStageScores[stageId]) {
        const jEntries = relevantJudgeEntries(team, stageId);
        if (jEntries.length > 0) return true;
    }
    if (team.stageScores && team.stageScores[stageId] !== undefined && team.stageScores[stageId] !== null) {
        return true;
    }
    return false;
}

function getRankedTeamsForStage(teamsList, stage) {
    if (!stage || !teamsList) return [];
    const isSpeed = stage.unit === 'time' && (stage.timeOrder === 'asc' || !stage.timeOrder);
    const isTime = stage.unit === 'time' || stage.unit === 'time_asc' || stage.unit === 'time_desc';

    const list = teamsList.map(t => {
        const dnf = isTeamStageDnf(t, stage.id);
        const hasRec = hasTeamStageRecord(t, stage.id) && !dnf;
        return {
            team: t,
            val: getTeamStageValue(t, stage.id, isTime),
            hasRecord: hasRec,
            isDnf: dnf,
            rank: null
        };
    });

    list.sort((a, b) => {
        // Completed with records come first, then pending, then DNF
        if (a.hasRecord && !b.hasRecord) return -1;
        if (!a.hasRecord && b.hasRecord) return 1;
        if (!a.hasRecord && !b.hasRecord) {
            if (a.isDnf && !b.isDnf) return 1;
            if (!a.isDnf && b.isDnf) return -1;
            return 0;
        }

        if (isSpeed) {
            // Lowest time is rank 1 (ascending)
            return a.val - b.val;
        } else {
            // Highest points/time is rank 1 (descending)
            return b.val - a.val;
        }
    });

    // قانون ۲: رده‌بندی فشرده (Dense Ranking)
    // اگر دو تیم جمع امتیاز مساوی یا زمان مساوی داشتند، هر دو در یک جایگاه قرار می‌گیرند و امتیاز مساوی آن جایگاه را می‌گیرند
    // مثلا اگر دو تیم با هم اول شوند، هر دو رتبه اول و تیم بعدی رتبه دوم است.
    let denseRank = 1;
    for (let i = 0; i < list.length; i++) {
        if (!list[i].hasRecord || list[i].isDnf) {
            list[i].rank = '-';
            continue;
        }
        if (i > 0 && list[i - 1].hasRecord && !list[i - 1].isDnf && list[i].val === list[i - 1].val) {
            list[i].rank = list[i - 1].rank;
        } else {
            if (i > 0 && list[i - 1].hasRecord && !list[i - 1].isDnf) denseRank++;
            list[i].rank = denseRank;
        }
    }

    return list;
}

function getRankBadgeHtml(rank, isDnf = false) {
    if (isDnf || rank === '-') {
        return `<span class="stage-rank-badge rank-dnf" style="background: rgba(239, 68, 68, 0.2); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.4);" title="عدم اتمام مرحله (DNF - امتیاز ۰)"><i data-lucide="ban"></i> پایان‌نیافته (-)</span>`;
    } else if (rank === 1) {
        return `<span class="stage-rank-badge rank-1" title="مقام اول"><i data-lucide="medal"></i> رتبه ۱</span>`;
    } else if (rank === 2) {
        return `<span class="stage-rank-badge rank-2" title="مقام دوم"><i data-lucide="medal"></i> رتبه ۲</span>`;
    } else if (rank === 3) {
        return `<span class="stage-rank-badge rank-3" title="مقام سوم"><i data-lucide="medal"></i> رتبه ۳</span>`;
    } else if (typeof rank === 'number') {
        return `<span class="stage-rank-badge rank-other">رتبه ${faN(rank)}</span>`;
    } else {
        return `<span class="stage-rank-badge rank-pending">ثبت‌نشده</span>`;
    }
}

function getTeamOverallRank(teamId) {
    if (!currentTeams || currentTeams.length === 0) return 1;
    const sorted = [...currentTeams].sort((a, b) => (b.score || 0) - (a.score || 0));
    let denseRank = 1;
    for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && (sorted[i].score || 0) < (sorted[i - 1].score || 0)) {
            denseRank++;
        }
        if (sorted[i].id === teamId) {
            return denseRank;
        }
    }
    return 1;
}

function getPersianOrdinalRank(rank) {
    const ordinals = {
        1: 'رده اول جدول',
        2: 'رده دوم جدول',
        3: 'رده سوم جدول',
        4: 'رده چهارم جدول',
        5: 'رده پنجم جدول',
        6: 'رده ششم جدول',
        7: 'رده هفتم جدول',
        8: 'رده هشتم جدول',
        9: 'رده نهم جدول',
        10: 'رده دهم جدول',
        11: 'رده یازدهم جدول',
        12: 'رده دوازدهم جدول',
        13: 'رده سیزدهم جدول',
        14: 'رده چهاردهم جدول',
        15: 'رده پانزدهم جدول',
        16: 'رده شانزدهم جدول',
        17: 'رده هفدهم جدول',
        18: 'رده هجدهم جدول',
        19: 'رده نوزدهم جدول',
        20: 'رده بیستم جدول',
        21: 'رده بیست و یکم جدول',
        22: 'رده بیست و دوم جدول',
        23: 'رده بیست و سوم جدول',
        24: 'رده بیست و چهارم جدول',
        25: 'رده بیست و پنجم جدول',
        26: 'رده بیست و ششم جدول',
        27: 'رده بیست و هفتم جدول',
        28: 'رده بیست و هشتم جدول',
        29: 'رده بیست و نهم جدول',
        30: 'رده سی‌ام جدول'
    };
    if (ordinals[rank]) return ordinals[rank];
    return `رده ${formatNumber(rank, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa')} جدول`;
}
