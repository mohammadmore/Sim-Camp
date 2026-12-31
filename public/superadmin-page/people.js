// The list of people (referees who come back every time): kept once, picked into any camp.

const People = (() => {
    const ROLES = { operator: 'اپراتور', head_referee: 'سرداور', referee: 'داور' };
    const post = body => fetch('/superadmin/people', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(jsonOrThrow);
    const full = p => `${p.firstName || ''} ${p.lastName || ''}`.trim() || p.username;
    const fail = e => showToast(e.message, 'error');
    let list = [];

    const avatar = p => (p.profilePic ? `<img class="people-pic" src="${esc(safeUrl(appPath(p.profilePic)))}" alt="">` : `<span class="people-pic">${esc(monogram(full(p)))}</span>`);

    function open() {
        fetch('/superadmin/people').then(jsonOrThrow).then(d => { list = d.people; show(); }).catch(fail);
    }

    function show() {
        Help.show('بانک داورها', `
            <p class="manage-note">داورها و اپراتورهایی که در مسابقه‌های مختلف کار می‌کنند را یک بار اینجا وارد کنید و در فرم هر مسابقه با یک کلیک انتخابشان کنید. رمز هر نفر همراهش می‌آید.</p>
            <div class="manage-row"><button type="button" class="btn-primary" id="ppAdd"><i data-lucide="user-plus"></i> فرد جدید</button>
                ${allFetchedCamps.length ? `<select id="ppCamp" aria-label="مسابقه"><option value="">برداشتن از یک مسابقه…</option>${allFetchedCamps.map(c => `<option value="${esc(c.id)}">${esc(c.title || c.id)}</option>`).join('')}</select>` : ''}</div>
            <div id="ppForm"></div>
            ${list.length > 8 ? '<input type="search" id="ppFind" class="settings-input" placeholder="جستجوی نام" aria-label="جستجوی نام">' : ''}
            <div id="ppList">${list.map(p => `<div class="card-row" data-name="${esc((full(p) + ' ' + p.username).toLowerCase())}">${avatar(p)}<div><b>${esc(full(p))}</b><small>${ROLES[p.role] || ''}، <span dir="ltr">${esc(p.username)}</span>${p.phone ? `، <span dir="ltr">${esc(p.phone)}</span>` : ''}</small></div>
                <button type="button" data-edit="${esc(p.id)}">ویرایش</button></div>`).join('') || '<p class="manage-note">هنوز کسی در بانک نیست.</p>'}</div>`, { ok: false });
        const m = document.getElementById('helpModal');
        m.querySelector('#ppAdd').onclick = () => form({ role: 'referee' });
        m.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => form(list.find(p => p.id === b.dataset.edit)));
        const camp = m.querySelector('#ppCamp'), find = m.querySelector('#ppFind');
        if (camp) camp.onchange = () => camp.value && post({ op: 'import', campId: camp.value }).then(d => {
            list = d.people;
            show();
            showToast(d.added ? `${fmtNum(d.added)} نفر به بانک اضافه شد.` : 'همه کاربران این مسابقه از قبل در بانک هستند.', 'success');
        }).catch(fail);
        if (find) find.oninput = () => m.querySelectorAll('#ppList [data-name]').forEach(r => { r.hidden = !r.dataset.name.includes(find.value.trim().toLowerCase()); });
        refreshIcons();
    }

    function form(p) {
        const box = document.getElementById('ppForm');
        const input = (k, label, extra) => `<input type="text" data-k="${k}" class="settings-input" placeholder="${label}" aria-label="${label}" value="${esc(p[k] || '')}" ${extra || ''}>`;
        box.innerHTML = `<form class="people-form">
            ${input('firstName', 'نام')}${input('lastName', 'نام خانوادگی')}${input('username', 'نام کاربری', 'dir="ltr" autocapitalize="none" autocomplete="off"')}
            <input type="password" data-k="password" class="settings-input" placeholder="${p.id ? 'رمز (خالی = بدون تغییر)' : 'رمز عبور'}" aria-label="رمز عبور" autocomplete="new-password">
            <select data-k="role" class="settings-input" aria-label="نقش">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            ${input('phone', 'موبایل (اختیاری)', 'dir="ltr" inputmode="tel"')}
            <label class="file-pick"><input type="file" accept="image/*" id="ppPic"><i data-lucide="camera"></i> عکس (اختیاری) <span class="file-name"></span></label>
            <div class="manage-row"><button type="submit" class="btn-primary">ذخیره</button><button type="button" data-cancel>انصراف</button>${p.id ? '<button type="button" class="btn-danger" data-del>حذف از بانک</button>' : ''}</div>
            ${p.id ? '<p class="manage-note">تغییر اینجا روی مسابقه‌هایی که از قبل ساخته شده‌اند اثری ندارد.</p>' : ''}</form>`;
        const f = box.querySelector('form');
        f.onsubmit = async e => {
            e.preventDefault();
            const person = { id: p.id, profilePic: p.profilePic || '' };
            f.querySelectorAll('[data-k]').forEach(i => { person[i.dataset.k] = i.value.trim(); });
            const file = f.querySelector('#ppPic').files[0];
            try {
                if (file) person.profilePic = await compressImageFile(file, 400, 0.8);
                list = (await post({ op: 'save', person })).people;
                show();
                showToast(`«${full(person)}» ذخیره شد.`, 'success');
            } catch (err) { fail(err); }
        };
        f.querySelector('[data-cancel]').onclick = () => { box.innerHTML = ''; };
        const del = f.querySelector('[data-del]');
        if (del) del.onclick = async () => {
            if (await uiConfirm(`«${full(p)}» از بانک حذف شود؟ (در مسابقه‌های ساخته‌شده می‌ماند)`, { ok: 'حذف', danger: true })) post({ op: 'delete', id: p.id }).then(d => { list = d.people; show(); }).catch(fail);
        };
        refreshIcons();
        f.scrollIntoView({ block: 'nearest' });
        f.querySelector('input').focus();
    }

    // In the camp form: tick the people of this camp.
    function pick() {
        fetch('/superadmin/people').then(jsonOrThrow).then(d => {
            const rows = [...document.querySelectorAll('#usersList .user-item')];
            const have = new Set(rows.map(r => r.querySelector('.u-user').value.trim()));
            const free = d.people.filter(p => !have.has(p.username));
            Help.show('انتخاب از بانک داورها', free.length
                ? `<div id="ppPick">${free.map(p => `<label class="card-row"><input type="checkbox" value="${esc(p.id)}">${avatar(p)}<div><b>${esc(full(p))}</b><small>${ROLES[p.role] || ''}</small></div></label>`).join('')}</div><div class="manage-row"><button type="button" class="btn-primary" id="ppTake">افزودن به مسابقه</button></div>`
                : `<p class="manage-note">${d.people.length ? 'همه افراد بانک در این مسابقه هستند.' : 'بانک هنوز خالی است. از داشبورد، «بانک داورها» را باز کنید و افراد را وارد کنید یا از یک مسابقه بردارید.'}</p>`, { ok: free.length ? false : 'بستن' });
            const take = document.getElementById('ppTake');
            if (take) take.onclick = () => {
                const ids = [...document.querySelectorAll('#ppPick input:checked')].map(i => i.value);
                if (!ids.length) return showToast('دست‌کم یک نفر را انتخاب کنید.', 'error');
                // The empty row a new form starts with is not needed any more.
                rows.filter(r => !['.u-first', '.u-last', '.u-user', '.u-pass'].some(q => r.querySelector(q).value.trim()) && !r.dataset.hasPassword).forEach(r => r.remove());
                free.filter(p => ids.includes(p.id)).forEach(p => {
                    addUser(p.firstName, p.lastName, p.username, '', p.role, p.profilePic, '', true);
                    const row = document.querySelector('#usersList .user-item:last-child');
                    row.dataset.personId = p.id;
                    row.querySelector('.u-pass').placeholder = 'رمز از بانک';
                });
                FormGuard.touch('setup');
                document.getElementById('helpModal').style.display = 'none';
                showToast(`${fmtNum(ids.length)} نفر اضافه شد.`, 'success');
            };
        }).catch(fail);
    }
    return { open, pick };
})();
