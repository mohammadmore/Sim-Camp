// The full-screen animation of a new score.

const MAX_SPLASHES = 8;

function queueSplash(data, later) {
    const logId = data.logId || ('log_' + Date.now());
    if (shownLogs.has(logId)) return;
    shownLogs.add(logId);
    splashQueue.push({
        teamId: data.teamId, delta: data.delta, teamName: data.teamName, score: data.score, logId, user: data.user, tag: data.tag || '',
        image: data.image || '', happyImage: data.happyImage || '', sadImage: data.sadImage || '', teamColor: data.teamColor || ''
    });
    // Many referees at once: one animation per team with the sum, so the board never runs minutes behind.
    if (splashQueue.length > MAX_SPLASHES) {
        const byTeam = new Map();
        splashQueue.forEach(sp => {
            const m = byTeam.get(sp.teamId);
            if (!m) byTeam.set(sp.teamId, Object.assign({}, sp));
            else Object.assign(m, { delta: Math.round((m.delta + sp.delta) * 100) / 100, score: sp.score, user: null, tag: '', merged: true });
        });
        splashQueue.splice(0, splashQueue.length, ...[...byTeam.values()].filter(sp => sp.delta));
    }
    if (!isSplashing && !later) runSplashQueue();
}

// The table without the scores whose animation is still to come (unless many are waiting).
function stateBeforePending() {
    const st = structuredCopy(latestState);
    if (splashQueue.length < 3) splashQueue.forEach(sp => {
        const team = st.teams.find(t => t.id === sp.teamId);
        if (team) team.score = Math.round((team.score - sp.delta) * 100) / 100;
    });
    return st;
}

async function runSplashQueue() {
    // Score animation switched off for this camp: the table simply updates.
    if (!Feat.shown(latestState, 'splash')) {
        splashQueue.length = 0;
        isSplashing = false;
        if (latestState) renderBoard(latestState);
        return;
    }
    isSplashing = true; 
    const popup = document.querySelector('.splash-popup');
    const sirenOverlay = document.getElementById('sirenOverlay');

    const splashHeaderImg = document.getElementById('splashHeaderImg');
    const splashHeaderPlaceholder = document.getElementById('splashHeaderPlaceholder');
    const splashTeamName = document.getElementById('splashTeamName');
    
    const splashRefereeAvatarWrap = document.getElementById('splashRefereeAvatarWrap');
    const splashRefereeImg = document.getElementById('splashRefereeImg');
    const splashRefereePlaceholder = document.getElementById('splashRefereePlaceholder');
    const splashRefereeName = document.getElementById('splashRefereeName');
    const splashRefereeRole = document.getElementById('splashRefereeRole');

    const splashScoreValue = document.getElementById('splashScoreValue');
    const splashTagWrap = document.getElementById('splashTagWrap');

    while (splashQueue.length > 0) {
        let sp = splashQueue.shift();
        popup.id = 'splash-' + sp.logId;
        
        // Add blur before showing
        document.getElementById('board').classList.add('blurred-board');
        
        const isPositive = sp.delta > 0;
        const color = isPositive ? 'var(--success-color)' : 'var(--danger-color)';
        const sign = isPositive ? '+' : '-';
        const formattedDelta = formatNumber(Math.abs(sp.delta), latestState?.numLang || 'fa');
        
        // Determine photo: happy image for +, sad image for -, fallback to default team image
        const targetTeam = (latestState?.teams || []).find(t => t.id === sp.teamId);
        let teamPhoto = '';
        const mood = Feat.shown(latestState, 'moodImages');

        if (!mood) {
            teamPhoto = sp.image || targetTeam?.image || '';
        } else if (isPositive) {
            if (sp.happyImage || targetTeam?.happyImage) {
                teamPhoto = sp.happyImage || targetTeam?.happyImage;
            } else if (sp.image || targetTeam?.image) {
                teamPhoto = sp.image || targetTeam?.image;
            }
        } else {
            if (sp.sadImage || targetTeam?.sadImage) {
                teamPhoto = sp.sadImage || targetTeam?.sadImage;
            } else if (sp.image || targetTeam?.image) {
                teamPhoto = sp.image || targetTeam?.image;
            }
        }

        // 1. Header Banner & Subtle Fade
        if (teamPhoto) {
            splashHeaderImg.src = teamPhoto;
            splashHeaderImg.style.display = 'block';
            splashHeaderPlaceholder.style.display = 'none';
        } else {
            splashHeaderImg.style.display = 'none';
            splashHeaderPlaceholder.style.display = 'flex';
            const tCol = sp.teamColor || targetTeam?.color || '#3b82f6';
            splashHeaderPlaceholder.style.background = `linear-gradient(135deg, ${hexToRgba(tCol, 0.55)} 0%, rgba(15, 23, 42, 0.95) 100%)`;
        }

        // 2. Team name MUCH LARGER right on the fade boundary
        if (splashTeamName) {
            splashTeamName.textContent = sp.teamName || targetTeam?.name || 'تیم';
        }

        // 3. Referee profile (Right) & Score (Left)
        let uPic = '';
        let uName = sp.merged ? 'چند ثبت پشت سر هم' : 'داور مسابقه';
        let uRole = 'ثبت امتیاز';
        if (sp.user) {
            uPic = sp.user.profilePic || sp.user.photo || sp.user.avatar || sp.user.image || '';
            uName = (sp.user.firstName ? `${sp.user.firstName} ${sp.user.lastName || ''}`.trim() : sp.user.username) || 'داور';
            uRole = { head_referee: 'سرداور', referee: 'داور مسابقه', operator: 'اپراتور', admin: 'مدیر' }[sp.user.role] || 'داور';
        }

        if (uPic) {
            splashRefereeImg.src = uPic;
            splashRefereeImg.style.display = 'block';
            splashRefereePlaceholder.style.display = 'none';
        } else {
            splashRefereeImg.style.display = 'none';
            splashRefereePlaceholder.style.display = 'flex';
        }
        if (splashRefereeAvatarWrap) {
            splashRefereeAvatarWrap.style.borderColor = color;
        }
        if (splashRefereeName) splashRefereeName.textContent = uName;
        if (splashRefereeRole) splashRefereeRole.textContent = uRole;

        if (splashScoreValue) {
            splashScoreValue.textContent = `${sign}${formattedDelta}`;
            splashScoreValue.style.color = color;
        }

        if (splashTagWrap) {
            if (sp.tag) {
                splashTagWrap.style.display = 'block';
                splashTagWrap.innerHTML = `<div class="splash-tag-badge" style="color: ${color};"><i data-lucide="tag" style="width: 15px; height: 15px;"></i> <span>${esc(sp.tag)}</span></div>`;
            } else {
                splashTagWrap.style.display = 'none';
            }
        }

        if (typeof refreshIcons === 'function') refreshIcons();

        // 4. Trigger Confetti & Positive Aura or Emergency Siren Lights & Alarm
        if (isPositive) {
            popup.classList.remove('negative-alarm');
            popup.classList.add('positive-glow');
            if (splashScoreValue) {
                splashScoreValue.classList.remove('siren-score-negative');
                splashScoreValue.classList.add('siren-score-positive');
            }
            if (sirenOverlay) sirenOverlay.style.display = 'none';
            stopSirenAlarm();
            triggerConfetti();
            playSuccessChime();
        } else {
            popup.classList.remove('positive-glow');
            popup.classList.add('negative-alarm');
            if (splashScoreValue) {
                splashScoreValue.classList.remove('siren-score-positive');
                splashScoreValue.classList.add('siren-score-negative');
            }
            if (sirenOverlay) sirenOverlay.style.display = 'block';
            startSirenAlarm();
        }
        
        // Reset position for centered flexbox
        popup.style.position = 'relative';
        popup.style.top = ''; 
        popup.style.left = '';
        popup.style.transform = '';
        popup.classList.remove('fly');
        popup.classList.add('show');
        
        // Shorter when more scores are waiting
        await sleep(splashQueue.length > 4 ? 900 : (splashQueue.length > 1 ? 1400 : 2500));
        
        // Stop alarm and siren effects before flying
        stopSirenAlarm();
        if (sirenOverlay) sirenOverlay.style.display = 'none';
        popup.classList.remove('negative-alarm');
        popup.classList.remove('positive-glow');
        if (splashScoreValue) {
            splashScoreValue.classList.remove('siren-score-negative');
            splashScoreValue.classList.remove('siren-score-positive');
        }

        // Remove blur immediately when it starts flying
        document.getElementById('board').classList.remove('blurred-board');
        
        // Fly to Team's row (specifically the score element)
        const teamRow = document.getElementById('team-' + sp.teamId);
        if (teamRow) {
            const scoreEl = teamRow.querySelector('.score-val');
            if (scoreEl) {
                const rect = scoreEl.getBoundingClientRect();
                const popupRect = popup.getBoundingClientRect();
                popup.style.position = 'fixed';
                popup.style.top = (popupRect.top + popupRect.height/2) + 'px';
                popup.style.left = (popupRect.left + popupRect.width/2) + 'px';
                
                popup.offsetHeight;
                
                popup.style.top = (rect.top + rect.height/2) + 'px';
                popup.style.left = (rect.left + rect.width/2) + 'px';
            }
            popup.classList.add('fly');
            await sleep(400);
        }
        
        popup.classList.remove('show');
        popup.classList.remove('fly');
        
        if (latestState) {
            renderBoard(stateBeforePending());
        }
        popup.id = 'splashPopup';
        
        await sleep(splashQueue.length > 1 ? 300 : 1000);
    }
    isSplashing = false; 
    document.getElementById('board').classList.remove('blurred-board');
    stopSirenAlarm();
    if (sirenOverlay) sirenOverlay.style.display = 'none';
    popup.classList.remove('negative-alarm', 'positive-glow');
    if (splashScoreValue) {
        splashScoreValue.classList.remove('siren-score-negative', 'siren-score-positive');
    }
    if (latestState) renderBoard(latestState);
}
