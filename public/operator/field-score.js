// Referee screen: scoring the chosen team (sign, value wheel, tag, submit, undo).

let fjCurrentSign = '+';
let fjCurrentValue = 5;
let fjSelectedTag = null;
let fjSending = false; // a second tap while the first one is on its way must not score twice

function renderFjValueWheel() {
    const valWheel = document.getElementById('fjValueWheel');
    if (!valWheel) return;
    let valHtml = '<div class="wheel-highlight"></div><div style="height: 70px;"></div>';
    let vals = [];
    if (typeof currentFieldJudgingMode !== 'undefined' && currentFieldJudgingMode === 'restricted') {
        vals = (typeof currentFieldJudgingValues !== 'undefined' && currentFieldJudgingValues.length > 0) ? currentFieldJudgingValues : [5, 10, 15, 20];
    } else {
        for (let i = 5; i <= 100; i += 5) vals.push(i);
    }
    vals.forEach(i => {
        valHtml += `<div class="wheel-item" data-val="${i}" role="button" tabindex="0" onclick="selectPresetValue(${i})" style="cursor: pointer;">${formatNumber(i, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa')}</div>`;
    });
    valHtml += '<div style="height: 70px;"></div>';
    valWheel.innerHTML = valHtml;

    if (typeof fjCurrentValue !== 'undefined' && !vals.includes(fjCurrentValue)) {
        fjCurrentValue = vals[0] || 5;
    }
    renderFjPresetChips(vals);
}

function renderFjPresetChips(vals) {
    const container = document.getElementById('fjPresetChipsContainer');
    if (!container) return;
    if (typeof currentFieldJudgingMode !== 'undefined' && currentFieldJudgingMode === 'restricted') {
        container.style.display = 'flex';
        container.innerHTML = '';
        vals.forEach(val => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'fj-preset-chip' + (typeof fjCurrentValue !== 'undefined' && val === fjCurrentValue ? ' active' : '');
            chip.innerText = formatNumber(val, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa');
            chip.onclick = () => selectPresetValue(val);
            container.appendChild(chip);
        });
    } else {
        container.style.display = 'none';
        container.innerHTML = '';
    }
}

function selectPresetValue(val) {
    if (typeof fjCurrentValue !== 'undefined') fjCurrentValue = parseInt(val);
    const valWheel = document.getElementById('fjValueWheel');
    if (valWheel) {
        const item = valWheel.querySelector(`.wheel-item[data-val="${val}"]`);
        if (item) {
            const itemCenter = item.offsetTop + item.offsetHeight / 2;
            valWheel.scrollTo({ top: itemCenter - valWheel.clientHeight / 2, behavior: 'smooth' });
            valWheel.querySelectorAll('.wheel-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
        }
    }
    const chipContainer = document.getElementById('fjPresetChipsContainer');
    if (chipContainer) {
        chipContainer.querySelectorAll('.fj-preset-chip').forEach(c => {
            const cVal = c.innerText.trim();
            const expected = formatNumber(val, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa').toString();
            c.classList.toggle('active', cVal === expected);
        });
    }
    if (typeof updateFjPreview === 'function') updateFjPreview();
}

function selectFjTeam(circleEl, team) {
    if (!team) return;
    fjSelectedTeamId = team.id;
    fjSelectedTag = null;
    
    document.getElementById('fjMainTitle').innerText = team.name;
    document.getElementById('fjMainTitle').style.opacity = '1';
    document.getElementById('fjBackBtn').style.opacity = '1';
    document.getElementById('fjBackBtn').style.pointerEvents = 'auto';

    // Hide teams grid and bottom bar, show selected team scoring view with 16:9 banner header
    const teamsContainer = document.getElementById('fjTeamsContainer');
    if (teamsContainer) teamsContainer.style.display = 'none';
    const bottomBar = document.getElementById('fjBottomBar');
    if (bottomBar) bottomBar.style.display = 'none';
    const selectedView = document.getElementById('fjSelectedTeamView');
    if (selectedView) selectedView.style.display = 'flex';

    // Populate 16:9 Banner Card
    const bannerImg = document.getElementById('fjTeamBannerImg');
    const bannerPlaceholder = document.getElementById('fjTeamBannerPlaceholder');
    const bannerName = document.getElementById('fjTeamBannerName');
    const bannerScore = document.getElementById('fjTeamBannerScore');
    const bannerOrb = document.getElementById('fjTeamBannerOrb');

    if (bannerName) bannerName.innerText = team.name;
    updateFjSelectedTeamBanner(team);

    const teamPhoto = team.image || team.photo || team.teamPhoto || '';
    const bannerCard = document.querySelector('.fj-team-banner-card');
    if (bannerCard) bannerCard.classList.toggle('no-photo', !teamPhoto);
    if (teamPhoto) {
        bannerImg.src = teamPhoto;
        bannerImg.style.display = 'block';
        bannerPlaceholder.style.display = 'none';
    } else {
        bannerImg.src = '';
        bannerImg.style.display = 'none';
        bannerPlaceholder.style.display = 'flex';
    }

    // Reset selections to defaults (+ and default value)
    let vals = [];
    if (currentFieldJudgingMode === 'restricted') {
        vals = (currentFieldJudgingValues && currentFieldJudgingValues.length > 0) ? currentFieldJudgingValues : [5, 10, 15, 20];
    } else {
        for (let i = 5; i <= 100; i += 5) vals.push(i);
    }
    fjCurrentValue = vals[0] || 5;

    const valWheel = document.getElementById('fjValueWheel');
    if (valWheel) {
        valWheel.scrollTo({ top: 0, behavior: 'auto' });
        // the starting value looks selected, not greyed out
        valWheel.querySelectorAll('.wheel-item').forEach(i => i.classList.toggle('active', String(i.dataset.val) === String(fjCurrentValue)));
    }

    selectFjSign('+');
    BackNav.arm();
    if (window.OPF) OPF.onTeamSelected(team);
    if (typeof refreshIcons === 'function') refreshIcons();
}

function selectFjSign(sign) {
    if (sign !== '+' && sign !== '-') return;
    fjCurrentSign = sign;
    fjSelectedTag = null; // Reset selected tag when changing sign

    const signWheel = document.getElementById('fjSignWheel');
    if (signWheel) {
        signWheel._isProgrammaticScroll = true;
        clearTimeout(signWheel._progScrollTimeout);
        signWheel._progScrollTimeout = setTimeout(() => {
            signWheel._isProgrammaticScroll = false;
        }, 350);

        const item = signWheel.querySelector(`.wheel-item[data-val="${sign}"]`);
        if (item) {
            const itemCenter = item.offsetTop + item.offsetHeight / 2;
            signWheel.scrollTo({ top: itemCenter - signWheel.clientHeight / 2, behavior: 'smooth' });
            signWheel.querySelectorAll('.wheel-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
        }
    }

    const btnPlus = document.getElementById('fjSignBtnPlus');
    const btnMinus = document.getElementById('fjSignBtnMinus');
    if (btnPlus) btnPlus.classList.toggle('active', sign === '+');
    if (btnMinus) btnMinus.classList.toggle('active', sign === '-');

    renderFjTags(fjCurrentSign);
    updateFjPreview();
}

// Populate Wheels on page load
document.addEventListener("DOMContentLoaded", () => {
    initWheel('fjSignWheel', (val) => {
        if (val === '+' || val === '-') {
            if (fjCurrentSign !== val) {
                fjCurrentSign = val;
                fjSelectedTag = null;
                const btnPlus = document.getElementById('fjSignBtnPlus');
                const btnMinus = document.getElementById('fjSignBtnMinus');
                if (btnPlus) btnPlus.classList.toggle('active', val === '+');
                if (btnMinus) btnMinus.classList.toggle('active', val === '-');
                renderFjTags(fjCurrentSign);
                updateFjPreview();
            }
        }
    });

    initWheel('fjValueWheel', (val) => {
        fjCurrentValue = parseInt(val);
        updateFjPreview();
    });
});

function initWheel(containerId, onSelect) {
    const container = document.getElementById(containerId);
    if(!container) return;

    // 1. Native scroll listener (touch swipe on mobile, smooth scroll)
    container.addEventListener('scroll', () => {
        if (container._isProgrammaticScroll) return;
        clearTimeout(container.scrollTimeout);
        container.scrollTimeout = setTimeout(() => {
            if (container._isProgrammaticScroll) return;
            snapWheelToCenter(container, onSelect);
        }, 60);
    });

    // 2. Desktop mouse wheel interaction
    container.addEventListener('wheel', (e) => {
        if (containerId === 'fjSignWheel') {
            e.preventDefault();
            if (e.deltaY > 0) {
                selectFjSign('-');
            } else if (e.deltaY < 0) {
                selectFjSign('+');
            }
        }
    }, { passive: false });

    // 3. Desktop mouse click anywhere on the container
    container.addEventListener('click', (e) => {
        const item = e.target.closest('.wheel-item');
        if (item && item.dataset.val) {
            if (containerId === 'fjSignWheel') {
                selectFjSign(item.dataset.val);
            } else if (containerId === 'fjValueWheel') {
                selectPresetValue(item.dataset.val);
            }
            return;
        }
        if (containerId === 'fjSignWheel') {
            const rect = container.getBoundingClientRect();
            const clickY = e.clientY - rect.top;
            if (clickY < rect.height / 2) {
                selectFjSign('+');
            } else {
                selectFjSign('-');
            }
        }
    });

    // 4. Desktop mouse drag-to-scroll support
    let isMouseDown = false;
    let startY = 0;
    let startScrollTop = 0;
    let hasDragged = false;

    container.addEventListener('mousedown', (e) => {
        isMouseDown = true;
        hasDragged = false;
        startY = e.pageY;
        startScrollTop = container.scrollTop;
        container.style.cursor = 'grabbing';
        container.style.scrollSnapType = 'none';
    });

    window.addEventListener('mousemove', (e) => {
        if (!isMouseDown) return;
        const deltaY = e.pageY - startY;
        if (Math.abs(deltaY) > 4) hasDragged = true;
        container.scrollTop = startScrollTop - deltaY;
    });

    window.addEventListener('mouseup', () => {
        if (!isMouseDown) return;
        isMouseDown = false;
        container.style.cursor = 'pointer';
        container.style.scrollSnapType = 'y mandatory';
        if (hasDragged) {
            snapWheelToCenter(container, onSelect);
        }
    });
}

function snapWheelToCenter(container, onSelect) {
    if (container._isProgrammaticScroll) return;
    const items = container.querySelectorAll('.wheel-item');
    let closest = null;
    let minDiff = Infinity;
    const containerCenter = container.scrollTop + container.clientHeight / 2;
    
    items.forEach(item => {
        const itemCenter = item.offsetTop + item.offsetHeight / 2;
        const diff = Math.abs(containerCenter - itemCenter);
        if (diff < minDiff) {
            minDiff = diff;
            closest = item;
        }
        item.classList.remove('active');
    });
    
    if (closest) {
        closest.classList.add('active');
        if (container.id === 'fjSignWheel') {
            const signVal = closest.dataset.val;
            if (signVal === '+' || signVal === '-') {
                fjCurrentSign = signVal;
                const btnPlus = document.getElementById('fjSignBtnPlus');
                const btnMinus = document.getElementById('fjSignBtnMinus');
                if (btnPlus) btnPlus.classList.toggle('active', signVal === '+');
                if (btnMinus) btnMinus.classList.toggle('active', signVal === '-');
                renderFjTags(fjCurrentSign);
            }
        }
        if (typeof onSelect === 'function') onSelect(closest.dataset.val);
        if (typeof updateFjPreview === 'function') updateFjPreview();
    }
}

function renderFjTags(sign) {
    const grid = document.getElementById('fjTagsGrid');
    const header = document.getElementById('fjTagsHeader');
    if (!grid) return;
    grid.innerHTML = '';

    const tagsList = sign === '+' ? (currentPositiveTags || []) : (currentNegativeTags || []);
    if (header) {
        header.innerHTML = sign === '+' 
            ? '<i data-lucide="tag" style="width: 14px; height: 14px; color: #00e676;"></i> برچسب مثبت (اختیاری):'
            : '<i data-lucide="tag" style="width: 14px; height: 14px; color: #ff1744;"></i> برچسب منفی (اختیاری):';
        if (typeof refreshIcons === 'function') refreshIcons();
    }

    if (tagsList.length === 0) {
        grid.innerHTML = '<span style="font-size: 13px; opacity: 0.6; padding: 5px;">برچسبی برای این حالت تعریف نشده است</span>';
        return;
    }

    tagsList.forEach(tag => {
        const isPos = sign === '+';
        const isActive = fjSelectedTag === tag;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.setAttribute('aria-pressed', String(isActive));
        pill.className = `fj-tag-pill ${isPos ? 'positive' : 'negative'} ${isActive ? 'active' : ''}`;
        pill.innerHTML = `<span>${esc(tag)}</span>${isActive ? '<span style="font-size: 13px;">✓</span>' : ''}`;
        pill.onclick = () => toggleFjTag(tag);
        grid.appendChild(pill);
    });
}

function toggleFjTag(tag) {
    if (fjSelectedTag === tag) {
        fjSelectedTag = null;
    } else {
        fjSelectedTag = tag;
    }
    renderFjTags(fjCurrentSign);
    updateFjPreview();
}

function updateFjPreview() {
    const preview = document.getElementById('fjPreviewValue');
    const submitBtn = document.getElementById('fjSubmitBtn');
    const valWheelItems = document.querySelectorAll('#fjValueWheel .wheel-item');
    const signWheelItems = document.querySelectorAll('#fjSignWheel .wheel-item');
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    
    const formattedNumber = formatNumber(fjCurrentValue, typeof currentNumLang !== 'undefined' ? currentNumLang : 'fa');
    const text = fjCurrentSign + formattedNumber;
    if(preview) preview.innerText = text;
    
    const tagSnippet = fjSelectedTag ? ` <span style="font-size: 16px; margin-right: 6px; font-weight: 500; opacity: 0.95;">(${esc(fjSelectedTag)})</span>` : '';

    if (fjCurrentSign === '+') {
        const activeColor = isDark ? '#00e676' : '#059669';
        const inactiveColor = isDark ? 'rgba(255,255,255,0.35)' : 'rgba(30,41,59,0.35)';
        if(submitBtn) {
            if (isDark) {
                submitBtn.style.background = 'rgba(0, 230, 118, 0.85)';
                submitBtn.style.color = '#0f172a';
                submitBtn.style.boxShadow = '0 8px 24px rgba(0, 230, 118, 0.35)';
                submitBtn.style.border = '1px solid rgba(255,255,255,0.3)';
            } else {
                submitBtn.style.background = '#047857';
                submitBtn.style.color = '#ffffff';
                submitBtn.style.boxShadow = '0 8px 24px rgba(5, 150, 105, 0.35)';
                submitBtn.style.border = '1px solid rgba(255,255,255,0.4)';
            }
            submitBtn.style.backdropFilter = 'blur(10px)';
            submitBtn.innerHTML = `ثبت <span id="fjPreviewValue" dir="ltr" style="font-size: 26px;">${esc(text)}</span>${tagSnippet}`;
        }
        valWheelItems.forEach(i => i.style.color = i.classList.contains('active') ? activeColor : inactiveColor);
        signWheelItems.forEach(i => i.style.color = i.classList.contains('active') ? activeColor : inactiveColor);
    } else {
        const activeColor = isDark ? '#ff1744' : '#dc2626';
        const inactiveColor = isDark ? 'rgba(255,255,255,0.35)' : 'rgba(30,41,59,0.35)';
        if(submitBtn) {
            if (isDark) {
                submitBtn.style.background = 'rgba(255, 23, 68, 0.85)';
                submitBtn.style.color = '#ffffff';
                submitBtn.style.boxShadow = '0 8px 24px rgba(255, 23, 68, 0.35)';
                submitBtn.style.border = '1px solid rgba(255,255,255,0.3)';
            } else {
                submitBtn.style.background = '#b91c1c';
                submitBtn.style.color = '#ffffff';
                submitBtn.style.boxShadow = '0 8px 24px rgba(220, 38, 38, 0.35)';
                submitBtn.style.border = '1px solid rgba(255,255,255,0.4)';
            }
            submitBtn.style.backdropFilter = 'blur(10px)';
            submitBtn.innerHTML = `ثبت <span id="fjPreviewValue" dir="ltr" style="font-size: 26px;">${esc(text)}</span>${tagSnippet}`;
        }
        valWheelItems.forEach(i => i.style.color = i.classList.contains('active') ? activeColor : inactiveColor);
        signWheelItems.forEach(i => i.style.color = i.classList.contains('active') ? activeColor : inactiveColor);
    }

    const btnPlus = document.getElementById('fjSignBtnPlus');
    const btnMinus = document.getElementById('fjSignBtnMinus');
    if (btnPlus) btnPlus.classList.toggle('active', fjCurrentSign === '+');
    if (btnMinus) btnMinus.classList.toggle('active', fjCurrentSign === '-');

    // Highlight active preset chip if restricted mode
    document.querySelectorAll('.fj-preset-chip').forEach(chip => {
        const raw = chip.innerText.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
        const num = parseInt(raw);
        if (num === fjCurrentValue) chip.classList.add('active');
        else chip.classList.remove('active');
    });
}

function submitFjScore() {
    if(isLocked) {
        showFloatingError("مسابقه قفل است.");
        return;
    }
    if (fjSending || !fjSelectedTeamId) return;
    fjSending = true;
    const btn = document.getElementById('fjSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'در حال ثبت…';
    const free = () => { fjSending = false; syncFjLock(); updateFjPreview(); };
    const delta = parseInt(fjCurrentSign + fjCurrentValue);
    const targetTeam = currentTeams.find(t => t.id === fjSelectedTeamId);
    const teamName = targetTeam ? targetTeam.name : 'نامشخص';
    
    const clientLogId = newClientLogId();
    const payload = {
        teamId: fjSelectedTeamId,
        delta: delta,
        tag: fjSelectedTag || '',
        clientLogId
    };
    if (window.OPF) Object.assign(payload, OPF.takeScoreExtras());
    
    OfflineQueue.send('/api/instant?id=' + campId, payload, `${fmtNum(delta, currentNumLang)} برای ${teamName}`).then(res => {
        if(res.success) {
            if (targetTeam) {
                targetTeam.score = (targetTeam.score || 0) + delta;
                updateFjSelectedTeamBanner(targetTeam);
            }
            offerScoreUndo(clientLogId, targetTeam, delta, res.queued);
            btn.innerHTML = res.queued ? '<i data-lucide="hourglass"></i> در صف ارسال' : '<i data-lucide="check"></i> ثبت شد';
            btn.style.background = '#3b82f6';
            refreshIcons();
            setTimeout(() => {
                fjSelectedTag = null;
                free();
                if (fjSelectedTeamId === payload.teamId) backToFjGrid();
            }, 700);
        }
    }).catch(e => { free(); showFloatingError("امتیاز ثبت نشد: " + e.message); });
}

// Undo for a just-recorded instant score (also works while it is still waiting offline).
function offerScoreUndo(logId, team, delta, queued) {
    const name = team ? team.name : '';
    const amount = `${delta > 0 ? '+' : ''}${fmtNum(delta, currentNumLang)}`;
    const text = queued ? `${amount} برای ${name} (در صف ارسال، بدون اینترنت)` : `${amount} برای ${name} ثبت شد`;
    undoToast(text, () => {
        const revertLocal = () => {
            if (team) { team.score = (team.score || 0) - delta; if (typeof updateFjSelectedTeamBanner === 'function' && fjSelectedTeamId === team.id) updateFjSelectedTeamBanner(team); }
            window.showToast('امتیاز لغو شد.', 'success');
            if (typeof renderPreviewBoard === 'function' && document.getElementById('operatorSection').style.display === 'block') renderPreviewBoard();
        };
        if (OfflineQueue.cancel(logId)) return revertLocal();
        fetch(`/api/undo_instant?id=${campId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ logId })
        }).then(jsonOrThrow).then(revertLocal).catch(e => window.showToast('لغو امتیاز انجام نشد: ' + e.message, 'error'));
    }, 8);
}
