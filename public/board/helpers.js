// Small helpers: digits, colours, counting numbers, translated texts, full-screen messages.

const formatNumber = (num, lang) => fmtNum(num, lang);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Analog Counter function
function hexToRgba(hex, alpha=0.3) { let c=hex?hex.substring(1):"ffffff"; if(c.length===3) c=c.split("").map(x=>x+x).join(""); return `rgba(${parseInt(c.slice(0,2),16)}, ${parseInt(c.slice(2,4),16)}, ${parseInt(c.slice(4,6),16)}, ${alpha})`; }

function animateValue(obj, start, end, duration, lang = 'fa') {
    let startTimestamp = null;
    const step = (timestamp) => {
        if (!startTimestamp) startTimestamp = timestamp;
        const progress = Math.min((timestamp - startTimestamp) / duration, 1);
        obj.innerText = formatNumber(Math.round(progress * (end - start) + start), lang);
        if (progress < 1) window.requestAnimationFrame(step);
        else obj.innerText = formatNumber(end, lang);
    };
    window.requestAnimationFrame(step);
}

function showBoardMessage(icon, html) {
    const m = document.getElementById('boardMessage');
    m.innerHTML = `<span class="empty-icon">${icon}</span>${html}`;
    m.style.display = 'block';
    board.style.display = 'none';
}

function hideBoardMessage() {
    document.getElementById('boardMessage').style.display = 'none';
    board.style.display = '';
}

const L = s => Feat.t(s, latestState && latestState.uiLang);

function refreshIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

document.addEventListener("DOMContentLoaded", refreshIcons);
