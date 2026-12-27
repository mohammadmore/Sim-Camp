// Starts the page. Loaded last, when every other file is ready.

document.addEventListener('DOMContentLoaded', () => { 
    updateThemeIcon(); 
    fetch('/api/settings').then(r=>r.json()).then(d=>{if(d.systemLogo)applySystemLogo(d.systemLogo)}); 
    if (Auth.get()) {
        // Session token from this tab: go straight to the dashboard (an expired token brings the login back).
        hideModal('loginSection');
        setTimeout(() => { showModal('dashboardSection', 'block'); }, 280);
        loadCamps();
        SAF.restore();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    refreshIcons();
    const sm = document.getElementById('setupModal');
    if (sm) {
        sm.addEventListener('click', (e) => {
            if (e.target.id === 'setupModal') backToDashboard();
        });
    }
});
