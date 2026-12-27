// Small helpers: API calls, digits, colours, toasts, list order.

function isManager() { return currentUser && (currentUser.role === 'operator' || currentUser.role === 'head_referee'); }

function apiPost(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(jsonOrThrow);
}

function displayUserName(u) {
    const full = `${u.firstName || ''} ${u.lastName || ''}`.trim();
    return full || u.username;
}

function formatNumber(num, lang) { return lang === 'fa' ? num.toString().replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]) : num; }

// Numbers in the camp's digits.
const faN = v => fmtNum(v, currentNumLang);

// Numeric value of a score entry ('-' / DNF counts as 0); decimals are kept.
function scoreNum(v) {
    if (v === '-' || (typeof v === 'string' && v.toLowerCase() === 'dnf')) return 0;
    const n = parseFloat(v);
    return isFinite(n) ? n : 0;
}

// The server is the single source of truth for scores; this only normalises the shape
// of the data and never invents or rewrites score entries.
function ensureLogsFormat(teams) {
    teams.forEach(team => {
        if (!team.scoreLogs || !Array.isArray(team.scoreLogs)) team.scoreLogs = [];
        if (!team.stageScores || typeof team.stageScores !== 'object' || Array.isArray(team.stageScores)) {
            team.stageScores = {};
        }
        if (!team.judgeStageScores || typeof team.judgeStageScores !== 'object' || Array.isArray(team.judgeStageScores)) {
            team.judgeStageScores = {};
        }
        for (let sId in team.judgeStageScores) {
            const jMap = team.judgeStageScores[sId];
            if (!jMap || typeof jMap !== 'object' || Array.isArray(jMap)) team.judgeStageScores[sId] = {};
        }
        if (typeof team.score !== 'number') team.score = parseFloat(team.score) || 0;
    });
}

function hexToRgba(hex, alpha) {
    if (!hex) hex = '#ffffff';
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(x => x + x).join('');
    const r = parseInt(hex.substring(0,2), 16) || 255;
    const g = parseInt(hex.substring(2,4), 16) || 255;
    const b = parseInt(hex.substring(4,6), 16) || 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

function parseColorToRgb(color) {
    if (!color) return { r: 59, g: 130, b: 246 };
    if (typeof color !== 'string') return { r: 59, g: 130, b: 246 };
    let str = color.trim().toLowerCase();
    if (str.startsWith('rgb')) {
        const m = str.match(/\d+/g);
        if (m && m.length >= 3) {
            return { r: parseInt(m[0], 10), g: parseInt(m[1], 10), b: parseInt(m[2], 10) };
        }
    }
    let hex = str.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(x => x + x).join('');
    if (hex.length === 6) {
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
            return { r, g, b };
        }
    }
    return { r: 59, g: 130, b: 246 };
}

// Calculates perceived luminance/brightness (0 - 255) using ITU-R BT.601 formula:
// (0.299*R + 0.587*G + 0.114*B)
function getPerceivedBrightness(color) {
    const { r, g, b } = parseColorToRgb(color);
    return (r * 299 + g * 587 + b * 114) / 1000;
}

// Determines text color based on average brightness threshold (128):
// If brightness >= 128 (light/bright color) -> pure black '#000000'
// If brightness < 128 (dark color) -> pure white '#ffffff'
function getContrastTextColor(color) {
    const brightness = getPerceivedBrightness(color);
    return brightness >= 128 ? '#000000' : '#ffffff';
}

function refreshIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

document.addEventListener("DOMContentLoaded", refreshIcons);

window.showToast = function(msg, type = 'error') {
    let existing = document.getElementById('floatingErrorToast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'floatingErrorToast';
    toast.className = `floating-toast ${type}`;
    
    const content = document.createElement('div');
    content.className = 'toast-content';
    content.innerHTML = esc(msg).replace(/\n/g, '<br>');
    
    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast-close';
    closeBtn.innerHTML = '×';
    closeBtn.onclick = () => toast.remove();
    
    toast.appendChild(content);
    toast.appendChild(closeBtn);
    
    document.body.appendChild(toast);

    if (type === 'success') {
        setTimeout(() => {
            if(document.body.contains(toast)) toast.remove();
        }, 4000);
    }
}

function showFloatingError(msg) {
    // Strip out the old inline span close button if it exists
    msg = msg.replace(/<span.*?onclick=".*?".*?>.*?<\/span>/gi, '');
    window.showToast(msg, 'error');
}

function moveItemUp(btn) {
    const item = btn.closest('.dynamic-item') || btn.parentElement;
    if (item && item.previousElementSibling) {
        item.parentElement.insertBefore(item, item.previousElementSibling);
    }
}

function moveItemDown(btn) {
    const item = btn.closest('.dynamic-item') || btn.parentElement;
    if (item && item.nextElementSibling) {
        item.parentElement.insertBefore(item.nextElementSibling, item);
    }
}

async function closeGuardedModal(id, guard) {
    if (!await FormGuard.confirmDiscard(guard)) return;
    document.getElementById(id).style.display = 'none';
}

// -----------------------------------------------------------------------
// Camp management: board control, results announcement, passwords,
// audit log, resets, printing and help.
// -----------------------------------------------------------------------
const ROLE_LABELS = { operator: 'اپراتور', head_referee: 'سرداور', referee: 'داور' };
