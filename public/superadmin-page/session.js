// Signing in and out.

window.onAuthExpired = function () {
    Auth.clear();
    if (typeof superadminLogout === 'function') superadminLogout();
    uiAlert('نشست سوپرادمین منقضی شده است. لطفاً دوباره وارد شوید.');
};

let loginBusy = false;

function superadminLogin() {
    if (loginBusy) return;
    loginBusy = true;
    const btn = document.querySelector('#loginSection .login-btn');
    btn.disabled = true;
    btn.textContent = 'در حال ورود…';
    const pass = document.getElementById('saPassword').value;
    fetch('/superadmin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign(SAF.loginBody(pass), { code: toEnDigits(document.getElementById('saCode').value).trim() || undefined }))
    })
    .finally(() => { loginBusy = false; btn.disabled = false; btn.textContent = 'ورود'; })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            Auth.set(data.token);
            SAF.onLogin(data.role);
            document.getElementById('saPassword').value = '';
            document.getElementById('saCode').value = '';
            document.getElementById('saCodeRow').style.display = 'none';
            document.getElementById('saErrorMsg').style.display = 'none';
            hideModal('loginSection');
            setTimeout(() => { showModal('dashboardSection', 'block'); }, 280);
            loadCamps();
            Help.once('superadmin', 'راهنمای پنل سوپرادمین', SUPERADMIN_HELP);
        } else {
            Auth.clear();
            document.getElementById('saCodeRow').style.display = data.needCode ? '' : 'none';
            document.getElementById('saCode').value = '';
            if (data.needCode) document.getElementById('saCode').focus();
            document.getElementById('saErrorMsg').innerText = data.message || data.error;
            document.getElementById('saErrorMsg').style.display = 'block';
        }
    }).catch(() => {
        document.getElementById('saErrorMsg').innerText = 'خطا در برقراری ارتباط با سرور';
        document.getElementById('saErrorMsg').style.display = 'block';
    });
}

function superadminLogout() {
    Auth.clear();
    // Clear password field
    const passInput = document.getElementById('saPassword');
    if(passInput) passInput.value = '';
    
    // Clear error message just in case
    const errMsg = document.getElementById('saErrorMsg');
    if(errMsg) {
        errMsg.style.display = 'none';
        errMsg.innerText = '';
    }

    // Animate transition back to login
    hideModal('dashboardSection');
    setTimeout(() => { showModal('loginSection', 'block'); }, 280);
}

// The way back in without the password: whoever can reach the files of the app owns it.
function showForgotPassword() {
    Help.show('رمز را فراموش کرده‌اید؟', `
        <p><b>برگزارکننده هستید؟</b> از سوپرادمین بخواهید در «برگزارکننده‌ها» برای شما رمز تازه بگذارد.</p>
        <p><b>سوپرادمین هستید؟</b> با دسترسی به هاست، رمز تازه می‌گذارید:</p>
        <ol>
            <li>وارد cPanel شوید و «File Manager» را باز کنید.</li>
            <li>به پوشه برنامه بروید؛ همان پوشه‌ای که فایل server.js در آن است.</li>
            <li>دکمه «File» را بزنید و فایلی با این نام بسازید: <b><bdi dir="ltr">reset-password.txt</bdi></b></li>
            <li>روی فایل «Edit» را بزنید، فقط رمز تازه (حداقل ۶ کاراکتر) را در خط اول بنویسید و ذخیره کنید.</li>
            <li>به همین صفحه برگردید و با رمز تازه وارد شوید. فایل خودش پاک می‌شود و ورود دومرحله‌ای هم خاموش می‌شود.</li>
        </ol>`, { ok: 'بستن' });
}
