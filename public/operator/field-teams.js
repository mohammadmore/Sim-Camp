// Referee screen: opening it, the grid of team cards and its layout.

let fjSelectedTeamId = null;

function updateFjRefereeHeader() {
    const refContainer = document.getElementById('fjRefereeInfo');
    if (!refContainer) return;
    if (currentUser) {
        const name = (currentUser.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : currentUser.username) || 'داور';
        const roleLabel = currentUser.role === 'head_referee' ? 'سرداور' : (currentUser.role === 'referee' ? 'داور' : 'اپراتور');
        const photoHtml = getUserAvatarHtml(currentUser, 36);
        
        refContainer.innerHTML = `
                <div style="display: flex; align-items: center; gap: 9px; background: var(--input-bg); padding: 4px 14px; border-radius: 30px; border: 1px solid var(--glass-border); box-shadow: 0 2px 8px rgba(0,0,0,0.06);">
                    ${photoHtml}
                    <div style="display: flex; flex-direction: column; text-align: right; line-height: 1.25;">
                        <span style="font-weight: bold; font-size: 14px; color: var(--text-color);">${esc(name)}</span>
                        <span style="font-size: 12px; opacity: 0.75; color: var(--text-color);">${roleLabel}</span>
                    </div>
                </div>
            `;
        if (typeof refreshIcons === 'function') refreshIcons();
    } else {
        refContainer.innerHTML = '';
    }
}

function applyGlassOrbStyle(card, color) {
    const { r, g, b } = parseColorToRgb(color);
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    const isLight = brightness >= 128;
    const textColor = isLight ? '#000000' : '#ffffff';

    card.classList.remove('is-light-bg', 'is-dark-bg');
    if (isLight) {
        card.classList.add('is-light-bg');
        card.style.background = `linear-gradient(145deg, rgba(${r}, ${g}, ${b}, 0.96) 0%, rgba(${Math.max(0, r - 35)}, ${Math.max(0, g - 35)}, ${Math.max(0, b - 35)}, 0.98) 100%)`;
        card.style.boxShadow = `
                0 8px 18px -4px rgba(0, 0, 0, 0.28),
                0 0 10px rgba(0, 0, 0, 0.12),
                inset 0 1px 1px rgba(255, 255, 255, 0.8)
            `;
        card.style.borderColor = `rgba(0, 0, 0, 0.22)`;
        card.style.setProperty('--fj-top-bar-bg', 'rgba(0, 0, 0, 0.22)');
    } else {
        card.classList.add('is-dark-bg');
        card.style.background = `linear-gradient(145deg, rgba(${r}, ${g}, ${b}, 0.92) 0%, rgba(${Math.round(r * 0.8)}, ${Math.round(g * 0.8)}, ${Math.round(b * 0.8)}, 0.98) 100%)`;
        card.style.boxShadow = `
                0 8px 18px -4px rgba(0, 0, 0, 0.4),
                0 0 12px -2px rgba(${r}, ${g}, ${b}, 0.45),
                inset 0 1px 1px rgba(255, 255, 255, 0.4)
            `;
        card.style.borderColor = `rgba(255, 255, 255, 0.4)`;
        card.style.setProperty('--fj-top-bar-bg', 'rgba(255, 255, 255, 0.85)');
    }
    card.style.color = textColor;
    card.style.setProperty('--fj-card-color', textColor);
    card.style.setProperty('--fj-card-shadow', isLight ? 'none' : '0 1.5px 4px rgba(0, 0, 0, 0.75)');
}

function applyMiniGlassOrbStyle(orb, color) {
    const { r, g, b } = parseColorToRgb(color);
    const isLight = getPerceivedBrightness(color) >= 128;
    orb.style.background = `linear-gradient(145deg, rgba(${r}, ${g}, ${b}, 0.95) 0%, rgba(${Math.round(r * 0.75)}, ${Math.round(g * 0.75)}, ${Math.round(b * 0.75)}, 0.98) 100%)`;
    orb.style.boxShadow = isLight
        ? `0 4px 10px rgba(0, 0, 0, 0.25), 0 0 6px rgba(0, 0, 0, 0.15), inset 0 1px 2px rgba(255, 255, 255, 0.8)`
        : `0 4px 10px rgba(0, 0, 0, 0.35), 0 0 8px rgba(${r}, ${g}, ${b}, 0.4), inset 0 1px 2px rgba(255, 255, 255, 0.5)`;
    orb.style.border = isLight ? '1.5px solid rgba(0, 0, 0, 0.3)' : '1.5px solid rgba(255, 255, 255, 0.7)';
}

function updateFjSelectedTeamBanner(team) {
    if (!team) return;
    const bannerScore = document.getElementById('fjTeamBannerScore');
    const bannerOrb = document.getElementById('fjTeamBannerOrb');

    if (bannerOrb) {
        applyMiniGlassOrbStyle(bannerOrb, team.color);
        const formatted = formatNumber(team.score || 0, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa');
        const brightness = getPerceivedBrightness(team.color || '#3b82f6');
        const textColor = brightness >= 155 ? '#0f172a' : '#ffffff';
        const shadow = brightness >= 155 ? '0 1px 2px rgba(255,255,255,0.9)' : '0 2px 4px rgba(0,0,0,0.9)';
        bannerOrb.innerHTML = `<span class="fj-orb-score-text" style="color: ${textColor}; text-shadow: ${shadow};">${formatted}</span>`;
    }

    if (bannerScore) {
        const rank = getTeamOverallRank(team.id);
        const rankText = getPersianOrdinalRank(rank);
        bannerScore.innerHTML = `<i data-lucide="trophy" style="width: 14px; height: 14px; margin-left: 5px; vertical-align: middle;"></i><span>${rankText}</span>`;
        if (typeof refreshIcons === 'function') refreshIcons();
    }
}

// Intelligent Responsive Grid Engine: Computes optimal column count & button size
// to maximize screen utilization on tablets and desktops while guaranteeing ALL teams
// fit simultaneously in the viewport without vertical scrolling.
function calculateOptimalFjGrid(count, containerWidth, containerHeight) {
    const isMobile = containerWidth < 600;
    const ratio = 1.28; // Standard elegant aspect ratio for badge cards
    
    if (isMobile) {
        // Mobile phones: Maintain the existing ergonomic layout that user confirmed is good
        const isPortrait = window.innerHeight >= window.innerWidth;
        let cols = 3;
        let maxSize = 145;
        let fontSize = "clamp(17px, 3.8vw, 24px)";
        if (count <= 2) {
            cols = count;
            maxSize = 160;
            fontSize = "clamp(19px, 4.2vw, 26px)";
        } else if (count <= 4) {
            cols = isPortrait ? 2 : 4;
            maxSize = 140;
            fontSize = "clamp(17px, 3.6vw, 23px)";
        } else if (count <= 6) {
            cols = isPortrait ? 2 : 3;
            maxSize = 125;
            fontSize = "clamp(16px, 3.2vw, 21px)";
        } else if (count <= 8) {
            cols = isPortrait ? 2 : 4;
            maxSize = 110;
            fontSize = "clamp(14px, 2.8vw, 19px)";
        } else if (count <= 10) {
            cols = isPortrait ? 3 : 5;
            maxSize = 98;
            fontSize = "clamp(13px, 2.5vw, 17px)";
        } else {
            cols = isPortrait ? 3 : 4;
            maxSize = 88;
            fontSize = "clamp(12px, 2.2vw, 16px)";
        }
        return {
            cols,
            cardWidth: maxSize,
            cardHeight: Math.round(maxSize / ratio),
            fontSize,
            gap: "clamp(10px, 2.5vmin, 20px)"
        };
    }
    
    // Tablets & Desktop Screens: Maximize screen usage while guaranteeing ALL teams fit without scroll
    const gapPx = Math.max(12, Math.min(26, Math.floor(containerWidth * 0.018)));
    let bestCols = 1;
    let bestFitW = 0;
    
    const maxCols = Math.min(count, containerWidth > 1400 ? 7 : (containerWidth > 1100 ? 6 : (containerWidth > 800 ? 5 : 4)));
    const minCols = Math.max(1, Math.min(2, count));
    
    for (let c = minCols; c <= maxCols; c++) {
        const r = Math.ceil(count / c);
        const availW = (containerWidth - (c - 1) * gapPx) / c;
        const availH = (containerHeight - (r - 1) * gapPx) / r;
        if (availW <= 0 || availH <= 0) continue;
        
        const fitW = Math.min(availW, availH * ratio);
        if (fitW > bestFitW) {
            bestFitW = fitW;
            bestCols = c;
        }
    }
    
    // 96% scaling factor for visual comfort and subtle margin breathing room
    const finalWidth = Math.max(100, Math.min(500, Math.floor(bestFitW * 0.96)));
    const finalHeight = Math.round(finalWidth / ratio);
    const fontPx = Math.max(16, Math.min(34, Math.round(finalWidth * 0.088)));
    
    return {
        cols: bestCols,
        cardWidth: finalWidth,
        cardHeight: finalHeight,
        fontSize: fontPx + "px",
        gap: gapPx + "px"
    };
}

function renderFjOrbs() {
    const container = document.getElementById("fjTeamsContainer");
    if (!container) return;
    container.innerHTML = "";
    const fjTeams = window.OPF ? OPF.visibleTeams(currentTeams) : currentTeams;
    const count = fjTeams.length;
    if (count === 0) {
        container.innerHTML = "<div style=\"color: var(--text-color); opacity: 0.7; font-size: 16px; margin: auto; grid-column: 1 / -1;\">هیچ تیمی برای داوری تعریف نشده است.</div>";
        return;
    }

    const modal = document.getElementById("fieldJudgingModal");
    const isModalVisible = modal && modal.style.display === "flex";
    const containerW = (isModalVisible && container.clientWidth > 0)
        ? container.clientWidth
        : (window.innerWidth - (window.innerWidth < 600 ? 24 : 64));
    const containerH = (isModalVisible && container.clientHeight > 0)
        ? container.clientHeight
        : (window.innerHeight - 150);

    const layout = calculateOptimalFjGrid(count, containerW, containerH);

    container.style.setProperty("--fj-cols", layout.cols);
    container.style.setProperty("--circle-max-size", layout.cardWidth + "px");
    container.style.setProperty("--circle-width", layout.cardWidth + "px");
    container.style.setProperty("--circle-height", layout.cardHeight + "px");
    container.style.setProperty("--fj-font-size", layout.fontSize);
    if (layout.gap) {
        container.style.setProperty("--fj-gap", layout.gap);
    }

    fjTeams.forEach(team => {
        const circle = document.createElement("div");
        circle.className = "fj-team-circle";
        circle.dataset.id = team.id;
        applyGlassOrbStyle(circle, team.color);

        const isLight = getPerceivedBrightness(team.color) >= 128;
        const textColor = isLight ? "#000000" : "#ffffff";

        circle.innerHTML = `<span class="fj-orb-text" style="color: ${textColor} !important; text-shadow: ${isLight ? "none" : "0 1.5px 4px rgba(0, 0, 0, 0.75)"} !important;">${esc(team.name)}</span>`;
        circle.onclick = () => selectFjTeam(circle, team);
        container.appendChild(circle);
    });
}

// Auto-recalculate on window resize and observer so teams always fit seamlessly
window.addEventListener("resize", () => {
    const modal = document.getElementById("fieldJudgingModal");
    if (modal && modal.style.display === "flex" && !fjSelectedTeamId) {
        renderFjOrbs();
    }
});

let lastRenderedOrbW = 0;
let lastRenderedOrbH = 0;
let fjResizeTimer = null;

if (typeof ResizeObserver !== "undefined") {
    const fjContainerObserver = new ResizeObserver(entries => {
        const modal = document.getElementById("fieldJudgingModal");
        if (modal && modal.style.display === "flex" && !fjSelectedTeamId && currentJudgingTab === 'field') {
            for (let entry of entries) {
                const w = Math.round(entry.contentRect.width);
                const h = Math.round(entry.contentRect.height);
                if (w > 0 && h > 0 && (Math.abs(w - lastRenderedOrbW) > 15 || Math.abs(h - lastRenderedOrbH) > 15)) {
                    clearTimeout(fjResizeTimer);
                    fjResizeTimer = setTimeout(() => {
                        lastRenderedOrbW = w;
                        lastRenderedOrbH = h;
                        renderFjOrbs();
                    }, 60);
                    break;
                }
            }
        }
    });
    document.addEventListener("DOMContentLoaded", () => {
        const cEl = document.getElementById("fjTeamsContainer");
        if (cEl) fjContainerObserver.observe(cEl);
    });
}

function openFieldJudging() {
    document.getElementById("fieldJudgingModal").style.display = "flex";
    updateFjRefereeHeader();
    updateThemeIcon();

    const lockBanner = document.getElementById("fjLockBanner");
    if (lockBanner) lockBanner.style.display = isLocked ? "flex" : "none";
    const submitBtn = document.getElementById("fjSubmitBtn");
    if (submitBtn) {
        submitBtn.disabled = !!isLocked;
        submitBtn.style.opacity = isLocked ? "0.5" : "1";
    }
    
    // Update scoreboard link in bottom bar
    const sbBtn = document.getElementById("fjScoreboardBtn");
    if (sbBtn) sbBtn.href = "board.html?id=" + campId;

    // Role-based controls in Field Judging
    const configBtn = document.getElementById("fjTagConfigBtn");
    const closeBtn = document.getElementById("fjCloseBtn");
    const logoutBtn = document.getElementById("fjLogoutBtn");
    
    if (currentUser && currentUser.role === "referee") {
        // Regular referee has dedicated direct view with logout
        if (configBtn) configBtn.style.display = "none";
        if (closeBtn) closeBtn.style.display = "none";
        if (logoutBtn) logoutBtn.style.display = "inline-flex";
    } else {
        // Operator or Head Referee has full control and can return to operator dashboard
        if (configBtn) configBtn.style.display = "inline-flex";
        if (closeBtn) closeBtn.style.display = "flex";
        if (logoutBtn) logoutBtn.style.display = "none";
    }

    if (typeof renderFjValueWheel === "function") renderFjValueWheel();
    resetFjGrid();
    
    // Ensure default tab is Field Judging ("داوری میدانی")
    switchJudgingTab('field');

    requestAnimationFrame(() => {
        if (!fjSelectedTeamId && currentJudgingTab === 'field') renderFjOrbs();
    });
    if (typeof refreshIcons === "function") refreshIcons();
}

function closeFieldJudging() {
    if (currentUser && currentUser.role === "referee") {
        // Regular referee stays in field judging
        return;
    }
    document.getElementById("fieldJudgingModal").style.display = "none";
}

function resetFjGrid() {
    fjSelectedTeamId = null;
    fjSelectedTag = null;
    const selectedView = document.getElementById("fjSelectedTeamView");
    if (selectedView) selectedView.style.display = "none";
    const teamsContainer = document.getElementById("fjTeamsContainer");
    if (teamsContainer) teamsContainer.style.display = (currentJudgingTab === 'field') ? "grid" : "none";
    const bottomBar = document.getElementById("fjBottomBar");
    if (bottomBar) bottomBar.style.display = (currentJudgingTab === 'field') ? "flex" : "none";
    document.getElementById("fjBackBtn").style.opacity = "0";
    document.getElementById("fjBackBtn").style.pointerEvents = "none";
    document.getElementById("fjMainTitle").innerText = (currentJudgingTab === 'field') ? "داوری میدانی" : "داوری مراحل";
    document.getElementById("fjMainTitle").style.opacity = "1";
    if (currentJudgingTab === 'field') {
        renderFjOrbs();
        requestAnimationFrame(() => {
            if (!fjSelectedTeamId) renderFjOrbs();
        });
    }
}

function backToFjGrid() {
    resetFjGrid();
}
