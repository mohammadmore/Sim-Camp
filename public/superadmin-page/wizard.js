// A new camp step by step: one part of the form at a time, checked before going on. The same fields as
// the full form, which stays one tap away.

const Wizard = (() => {
    const STEPS = [
        { key: 'info', title: 'مشخصات', hint: 'نام سازمان، عنوان، رمز اپراتور و نوع مسابقه.' },
        { key: 'teams', title: 'تیم‌ها', hint: 'دست‌کم دو تیم. نام و رنگ کافی است؛ عکس را بعداً هم می‌شود اضافه کرد.' },
        { key: 'stages', title: 'مراحل', hint: 'بازی‌ها یا ایستگاه‌هایی که نمره جدا می‌گیرند. برای هر کدام بگویید امتیازی است یا زمانی.' },
        { key: 'users', title: 'داورها', hint: 'برای هر داور نام کاربری و رمز بنویسید، یا از بانک داورها انتخاب کنید.' },
        { key: 'more', title: 'تنظیمات بیشتر', hint: 'همه این بخش اختیاری است؛ اگر مطمئن نیستید، بدون تغییر «ایجاد» را بزنید.' }
    ];
    let step = 0, on = false;
    const el = () => document.getElementById('setupSection');
    const withUsers = () => document.getElementById('campType').value !== 'simple';
    const shown = i => STEPS[i].key !== 'users' || withUsers();

    function start() { on = true; go(0); }
    function stop() { on = false; delete el().dataset.step; render(); }

    function go(i) {
        step = i;
        el().dataset.step = STEPS[i].key;
        render();
        el().scrollTop = 0;
        document.getElementById('setupModal').scrollTop = 0;
    }
    function next() {
        const problem = setupProblem(collectSetup(), STEPS[step].key);
        if (problem) return missing(...problem);
        let i = step + 1;
        while (i < STEPS.length - 1 && !shown(i)) i++;
        go(i);
    }
    function back() {
        let i = step - 1;
        while (i > 0 && !shown(i)) i--;
        go(Math.max(0, i));
    }

    function render() {
        const nav = document.getElementById('wizardNav'), bar = document.getElementById('wizardBar');
        document.querySelector('.setup-jump:not(#wizardNav)').hidden = on;
        document.querySelector('.setup-save-top').hidden = on;
        nav.hidden = bar.hidden = !on;
        document.getElementById('saveCampBtn').hidden = on && step < STEPS.length - 1;
        if (!on) return;
        const list = STEPS.map((s, i) => ({ ...s, i })).filter(s => shown(s.i));
        nav.innerHTML = list.map((s, n) => `<button type="button" class="${s.i === step ? 'on' : s.i < step ? 'done' : ''}" ${s.i > step ? 'disabled' : ''} ${s.i === step ? 'aria-current="step"' : ''} data-i="${s.i}"><b>${s.i < step ? '✓' : fmtNum(n + 1)}</b><span>${s.title}</span></button>`).join('');
        nav.querySelectorAll('button').forEach(b => b.onclick = () => go(Number(b.dataset.i)));
        document.getElementById('wizardHint').textContent = STEPS[step].hint;
        bar.querySelector('#wzBack').hidden = !step;
        bar.querySelector('#wzNext').hidden = step === STEPS.length - 1;
    }

    // An error found at the end: open the step where the field is.
    function reveal(field) {
        if (!on || !field) return;
        const at = field.closest('#usersSectionWrapper') ? 'users' : { grpInfo: 'info', grpType: 'info', grpTeams: 'teams', grpStages: 'stages' }[(field.closest('.form-group') || {}).id];
        if (at && STEPS[step].key !== at) go(STEPS.findIndex(s => s.key === at));
    }
    return { start, stop, next, back, render, reveal, active: () => on };
})();
