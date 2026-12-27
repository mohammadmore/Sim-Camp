// Light / dark theme. Loaded in <head>, so the board never flashes in the wrong colours.

const savedTheme = localStorage.getItem('theme') || 'light';

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    updateThemeIcon();
    if (latestState) renderBoard(stateBeforePending());
}

function updateThemeIcon() {
    const current = document.documentElement.getAttribute('data-theme');
    const icon = document.querySelector('.theme-toggle i, .theme-toggle svg');
    if (icon) {
        icon.outerHTML = current === 'dark' ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>'; if(typeof refreshIcons === 'function') refreshIcons();
    }
}

document.documentElement.setAttribute('data-theme', savedTheme);
document.addEventListener('DOMContentLoaded', () => { updateThemeIcon(); fetch('/api/settings').then(r=>r.json()).then(d=>{ if(d.systemLogo) { const el = document.getElementById('boardSystemLogo'); if(el) { el.src = d.systemLogo; el.style.display = 'block'; } } }); });
