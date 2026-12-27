// System settings: logo and the superadmin password.

function openGlobalSettings() {
    showModal('globalSettingsModal', 'flex');
    if(typeof refreshIcons === 'function') refreshIcons();
}

function closeGlobalSettings() {
    hideModal('globalSettingsModal');
}

function changeSuperadminPassword() {
    const cur = document.getElementById('saCurrentPass').value;
    const p1 = document.getElementById('saNewPass').value;
    const p2 = document.getElementById('saNewPass2').value;
    if (p1.length < 6) return window.showToast('رمز جدید باید حداقل ۶ کاراکتر باشد.', 'error');
    if (p1 !== p2) return window.showToast('تکرار رمز جدید مطابقت ندارد.', 'error');
    fetch('/superadmin/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: cur, newPassword: p1 }) })
        .then(jsonOrThrow)
        .then(res => {
            if (res.token) Auth.set(res.token);
            ['saCurrentPass', 'saNewPass', 'saNewPass2'].forEach(i => { document.getElementById(i).value = ''; });
            window.showToast('رمز سوپرادمین تغییر کرد.', 'success');
        })
        .catch(e => window.showToast(e.message, 'error'));
}

function loadGlobalSettings() {
    fetch('/api/settings')
    .then(res => res.json())
    .then(data => {
        if (data.systemLogo) {
            document.getElementById('sysLogoLink').value = data.systemLogo;
            applySystemLogo(data.systemLogo);
        }
    });
}

function applySystemLogo(url) {
    const el = document.getElementById('mainSystemLogo');
    if (el && url) {
        el.src = url;
        el.style.display = 'block';
    } else if (el) {
        el.style.display = 'none';
    }
}

async function saveGlobalSettings() {
    let logoUrl = document.getElementById('sysLogoLink').value;
    const fileInput = document.getElementById('sysLogoFile');
    
    const finishSave = async (url) => {
        try {
            await fetch('/api/settings', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ key: 'systemLogo', value: url })
            }).then(jsonOrThrow);
        } catch (e) {
            window.showToast('ذخیره تنظیمات انجام نشد: ' + e.message, 'error');
            return;
        }
        applySystemLogo(url);
        window.showToast('تنظیمات ذخیره شد', 'success');
    };

    if (fileInput.files && fileInput.files[0]) {
        logoUrl = await compressImageFile(fileInput.files[0], 512);
        document.getElementById('sysLogoLink').value = '';
        fileInput.value = '';
        const fn = fileInput.closest('.file-pick').querySelector('.file-name');
        if (fn) fn.textContent = '';
        await finishSave(logoUrl);
    } else {
        await finishSave(logoUrl);
    }
}

async function saveSetting(key, value) {
    await fetch('/api/settings', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ key, value })
    }).then(jsonOrThrow);
    applySystemLogo(value);
}
