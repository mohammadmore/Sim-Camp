// Sign-in cards (a QR code per person), team cards and member codes: on the screen, as links to send,
// and as sheets to print. Used by the operator panel and the superadmin panel.
(function () {
    const ROLES = { operator: 'اپراتور', head_referee: 'سرداور', referee: 'داور' };
    const linkOf = (campId, u) => appUrl(`operator.html?id=${encodeURIComponent(campId)}#k=${u.link}`);
    const teamUrl = (campId, t) => appUrl(`team.html?id=${encodeURIComponent(campId)}&team=${encodeURIComponent(t.id)}`);

    // Shows only the given sheets on paper; the page itself comes back afterwards.
    function print(html) {
        const old = document.getElementById('printArea');
        if (old) old.remove();
        const el = document.createElement('div');
        el.id = 'printArea';
        el.innerHTML = html;
        document.body.appendChild(el);
        document.body.classList.add('printing-cards');
        const back = () => { document.body.classList.remove('printing-cards'); el.remove(); window.removeEventListener('afterprint', back); };
        window.addEventListener('afterprint', back);
        const imgs = [...el.querySelectorAll('img')].map(i => (i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
        Promise.all(imgs).then(() => window.print());
    }
    const head = d => `<header>${d.logo ? `<img src="${esc(safeUrl(d.logo))}" alt="">` : ''}<div><b>${esc(d.title)}</b><small>${esc(d.orgName || '')}</small></div></header>`;
    const card = (d, title, sub, url, foot) => `<article class="pcard">${head(d)}<h3>${esc(title)}</h3><p>${sub}</p>${qrSvg(url, 4)}<footer>${foot}</footer></article>`;

    function send(name, text, url) {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ title: name, text, url }).catch(() => {});
        else copyText(`${text}\n${url}`);
    }

    function open(d, opts) {
        const id = opts.campId;
        const members = d.teams.filter(t => t.members.length);
        Help.show('کارت‌های ورود', `
            <p class="manage-note">هر کارت فقط برای یک نفر است و بدون رمز وارد حساب او می‌شود؛ آن را فقط به خودش بدهید. با تغییر رمز هر نفر، کارت قبلی او باطل می‌شود.</p>
            <div class="manage-row">
                ${d.users.length ? '<button type="button" class="manage-primary" data-print="users"><i data-lucide="printer"></i> چاپ کارت داورها</button>' : ''}
                ${d.teams.length ? '<button type="button" data-print="teams"><i data-lucide="printer"></i> چاپ کارت تیم‌ها</button>' : ''}
                ${members.length ? '<button type="button" data-print="members"><i data-lucide="printer"></i> چاپ کد شخصی اعضا</button>' : ''}
            </div>
            <h3>افراد</h3>${d.users.map((u, i) => `<div class="card-row"><div><b>${esc(u.name)}</b><small>${ROLES[u.role] || ''}</small></div>
                <button type="button" data-qr="${i}">QR</button><button type="button" data-send="${i}">فرستادن لینک</button></div><div class="card-qr" id="cardQr${i}" hidden></div>`).join('') || '<p class="manage-note">داوری تعریف نشده است.</p>'}
            ${d.teams.length ? `<h3>تیم‌ها</h3>${d.teams.map((t, i) => `<div class="card-row"><div><b>${esc(t.name)}</b>${t.pin ? `<small>کد تیم: <span dir="ltr">${esc(t.pin)}</span></small>` : ''}</div><button type="button" data-tsend="${i}">فرستادن لینک و کد</button></div>`).join('')}` : ''}
            ${opts.renew ? '<div class="manage-row"><button type="button" class="manage-danger" data-renew>باطل کردن همه کارت‌ها و ساختن کارت تازه</button></div>' : ''}`, { ok: 'بستن' });
        const m = document.getElementById('helpModal');
        const foot = 'با دوربین گوشی اسکن کنید تا وارد شوید.';
        const sheets = {
            users: () => d.users.map(u => card(d, u.name, ROLES[u.role] || '', linkOf(id, u), foot)).join(''),
            teams: () => d.teams.map(t => card(d, t.name, t.pin ? `کد تیم: <b dir="ltr">${esc(t.pin)}</b>` : 'صفحه تیم', teamUrl(id, t), 'امتیازها، نوبت بعدی و بخش‌های خصوصی تیم')).join(''),
            members: () => members.map(t => t.members.map(x => `<article class="pslip"><b>${esc(x.name)}</b><small>${esc(t.name)}</small><span dir="ltr">${esc(x.code)}</span><small>کد شخصی برای رأی‌گیری؛ به کسی نشان ندهید.</small></article>`).join('')).join('')
        };
        m.querySelectorAll('[data-print]').forEach(b => b.onclick = () => print(`<div class="psheet ${b.dataset.print}">${sheets[b.dataset.print]()}</div>`));
        m.querySelectorAll('[data-qr]').forEach(b => b.onclick = () => {
            const box = m.querySelector('#cardQr' + b.dataset.qr);
            if (!box.innerHTML) box.innerHTML = qrSvg(linkOf(id, d.users[b.dataset.qr]), 5);
            box.hidden = !box.hidden;
        });
        m.querySelectorAll('[data-send]').forEach(b => b.onclick = () => { const u = d.users[b.dataset.send]; send(d.title, I18N.t(`${u.name}، لینک ورود شخصی شما به «${d.title}»:`), linkOf(id, u)); });
        m.querySelectorAll('[data-tsend]').forEach(b => b.onclick = () => { const t = d.teams[b.dataset.tsend]; send(d.title, I18N.t(`صفحه تیم «${t.name}» در «${d.title}»`) + (t.pin ? '\n' + I18N.t(`کد تیم: ${t.pin}`) : ''), teamUrl(id, t)); });
        const renew = m.querySelector('[data-renew]');
        if (renew) renew.onclick = async () => {
            if (await uiConfirm('همه کارت‌ها و لینک‌های ورود قبلی باطل شوند؟ کسانی که الان وارد شده‌اند بیرون نمی‌روند، ولی باید کارت تازه بگیرند.', { danger: true, ok: 'باطل شوند' })) opts.renew().then(() => showToast('کارت‌های تازه آماده است.', 'success')).catch(e => showToast(e.message, 'error'));
        };
        refreshIcons();
    }

    // The list of the readiness check. labels: { go: button text } for what can be opened from here.
    const ICON = { ok: 'circle-check', warn: 'triangle-alert', bad: 'circle-x' };
    function checksHtml(checks, labels) {
        const bad = checks.filter(c => c.level === 'bad').length, warn = checks.filter(c => c.level === 'warn').length;
        const order = { bad: 0, warn: 1, ok: 2 };
        return `<p class="ready-sum ${bad ? 'bad' : warn ? 'warn' : 'ok'}">${bad ? `${fmtNum(bad)} مورد باید پیش از شروع درست شود` : warn ? `آماده است؛ ${fmtNum(warn)} مورد را ببینید` : 'همه چیز آماده است'}</p>` +
            [...checks].sort((a, b) => order[a.level] - order[b.level]).map(c => `<div class="ready-row ${c.level}"><i data-lucide="${ICON[c.level]}"></i><div><b>${esc(c.title)}</b>${c.text ? `<small>${esc(c.text)}</small>` : ''}</div>
                ${c.go && labels[c.go] ? `<button type="button" data-go="${esc(c.go)}">${labels[c.go]}</button>` : ''}</div>`).join('');
    }

    window.Cards = { open, checksHtml, print };
})();
