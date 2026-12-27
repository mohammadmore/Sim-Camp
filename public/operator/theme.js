// Light / dark theme. Loaded in <head>, so the page never flashes in the wrong colours.

const savedTheme = localStorage.getItem('theme') || 'light';

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    updateThemeIcon();
    if (typeof updateFjPreview === 'function') updateFjPreview();
}

function updateThemeIcon() {
    const current = document.documentElement.getAttribute('data-theme');
    const icons = document.querySelectorAll('.theme-toggle i, .theme-toggle svg, .theme-toggle-fj i, .theme-toggle-fj svg, button[onclick="toggleTheme()"] i, button[onclick="toggleTheme()"] svg');
    icons.forEach(icon => {
        icon.outerHTML = current === 'dark' ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
    });
    if(typeof refreshIcons === 'function') refreshIcons();
}

document.documentElement.setAttribute('data-theme', savedTheme);
document.addEventListener('DOMContentLoaded', () => { updateThemeIcon(); fetch('/api/settings').then(r=>r.json()).then(d=>{ if(d.systemLogo) { document.querySelectorAll('#mainSystemLogo, #opSystemLogo').forEach(el => { el.src = d.systemLogo; el.style.display = 'block'; }); } }); });
