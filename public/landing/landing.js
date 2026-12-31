// Landing page: the working model in the first screen, and the way into a camp.
(() => {
    // Phone number (tel:...), messenger link or page for new customers. While it is empty the button stays hidden.
    const CONTACT = '';

    const $ = id => document.getElementById(id);
    if (CONTACT) {
        document.querySelectorAll('[data-contact]').forEach(a => { a.href = CONTACT; a.hidden = false; });
        document.querySelector('[data-start]').hidden = true;
    }
    $('lang').replaceWith(I18N.picker('lang-picker'));

    // ---- The model: a tap on the phone moves the rows of the screen ----
    const teams = [
        ['عقاب‌ها', '#c43636', '#ef4444', 65], ['البرز', '#2f66c9', '#60a5fa', 60], ['خلیج فارس', '#157f45', '#4ade80', 55],
        ['کویر', '#98600a', '#fbbf24', 50], ['طوفان', '#8b45d9', '#c084fc', 40], ['رعد', '#c2347a', '#f472b6', 35]
    ].map(([name, color, edge, score]) => ({ name, color, edge, score }));
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const digits = { fa: '۰۱۲۳۴۵۶۷۸۹', ar: '٠١٢٣٤٥٦٧٨٩' }[I18N.lang];
    const num = n => String(n).replace(/\d/g, d => (digits ? digits[d] : d));
    const signed = n => (n > 0 ? '+' : '−') + num(Math.abs(n));
    let picked = teams[3], online = true, waiting = [], touched = false;

    teams.forEach(t => {
        t.row = document.createElement('li');
        t.row.style.cssText = `--c:${t.color};--e:${t.edge}`;
        t.row.innerHTML = `<span class="rank"></span><span class="name">${t.name}</span><span class="score" translate="no"></span>`;
        $('rows').append(t.row);
        t.tile = document.createElement('button');
        t.tile.type = 'button';
        t.tile.style.setProperty('--c', t.color);
        t.tile.textContent = t.name;
        t.tile.onclick = () => { touched = true; pick(t); };
        $('tiles').append(t.tile);
    });
    document.querySelectorAll('.keys button').forEach(b => { b.textContent = signed(+b.dataset.d); b.translate = false; });

    function pick(t) {
        picked = t;
        teams.forEach(x => x.tile.setAttribute('aria-pressed', x === t));
        $('picked').textContent = t.name;
    }

    function draw() {
        [...teams].sort((a, b) => b.score - a.score).forEach((t, i) => {
            t.row.style.setProperty('--i', i);
            t.row.classList.toggle('first', i === 0);
            t.row.children[0].textContent = num(i + 1);
            t.row.children[2].textContent = num(t.score);
        });
    }

    // The score travels from the button to its row.
    function send(t, d, from) {
        const land = () => { t.score = Math.max(0, t.score + d); draw(); };
        if (calm) return land();
        const a = from.getBoundingClientRect(), b = t.row.children[2].getBoundingClientRect();
        const chip = document.createElement('div');
        chip.className = 'fly';
        chip.dir = 'ltr';
        chip.translate = false;
        chip.textContent = signed(d);
        document.body.append(chip);
        const at = (r, s) => `translate(${r.left + r.width / 2 - chip.offsetWidth / 2}px, ${r.top}px) scale(${s})`;
        const run = chip.animate([{ transform: at(a, .8) }, { transform: at(a, 1.25), offset: .2 }, { transform: at(b, 1) }], { duration: 620, easing: 'cubic-bezier(.4,0,.2,1)' });
        run.onfinish = run.oncancel = () => { chip.remove(); land(); };
    }

    function give(d, from) {
        if (online) return send(picked, d, from);
        waiting.push([picked, d]);
        status();
    }

    function status() {
        $('net').setAttribute('aria-pressed', online);
        $('net').querySelector('svg, i').outerHTML = `<i data-lucide="${online ? 'wifi' : 'wifi-off'}"></i>`;
        $('netText').textContent = online ? 'اینترنت وصل است' : 'اینترنت قطع است';
        $('queue').textContent = waiting.length ? `${num(waiting.length)} امتیاز در صف ارسال` : online ? '' : 'امتیاز بدهید؛ در صف می‌ماند';
    }

    document.querySelectorAll('.keys button').forEach(b => { b.onclick = () => { touched = true; give(+b.dataset.d, b); }; });
    $('net').onclick = () => {
        touched = true;
        online = !online;
        const queue = online ? waiting.splice(0) : [];
        status();
        queue.forEach(([t, d], i) => setTimeout(() => send(t, d, $('net')), i * 260));
    };

    pick(picked);
    draw();
    // Plays by itself until the visitor takes over; only while it can be seen.
    let seen = false, step = 0;
    new IntersectionObserver(e => { seen = e[0].isIntersecting; }, { threshold: .3 }).observe($('demo'));
    const script = [[3, 10], [4, 10], [1, 5], [5, 10], [2, 10], [0, 5], [3, -5], [5, 10], [4, 5], [1, 10]];
    if (!calm) {
        const timer = setInterval(() => {
            if (touched) return clearInterval(timer);
            if (!seen || document.hidden) return;
            if (step >= script.length) return clearInterval(timer);
            const [i, d] = script[step++];
            pick(teams[i]);
            setTimeout(() => { if (!touched) send(teams[i], d, document.querySelector(`.keys [data-d="${d}"]`)); }, 450);
        }, 2400);
    }

    // ---- Into a camp: an id, or the whole link ----
    $('go').onsubmit = e => {
        e.preventDefault();
        const text = $('camp').value.trim();
        const id = (/[?&]id=([^&#\s]+)/.exec(text) || [0, text])[1];
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
            $('campErr').textContent = text ? 'این شناسه درست نیست. فقط حرف انگلیسی، عدد، خط تیره و زیرخط دارد.' : 'شناسه یا لینک مسابقه را بنویسید.';
            $('camp').focus();
            return;
        }
        location.href = `${e.submitter && e.submitter.value === 'board' ? 'board' : 'operator'}.html?id=${encodeURIComponent(id)}`;
    };
    $('camp').oninput = () => { $('campErr').textContent = ''; };

    // ---- Camps whose organizer chose to be listed here; nothing is shown while there is none ----
    fetch('api/public_camps').then(r => (r.ok ? r.json() : null)).then(d => {
        if (!d || !d.camps.length) return;
        d.camps.forEach(c => {
            const id = encodeURIComponent(c.id), li = document.createElement('li');
            li.innerHTML = '<div><b></b><span></span></div><p class="cta"><a class="btn"></a></p>';
            li.querySelector('b').textContent = c.title;
            li.querySelector('b').translate = false;
            li.querySelector('span').textContent = [c.orgName, `${num(c.teams)} تیم`, c.finished ? 'پایان یافته' : ''].filter(Boolean).join('، ');
            const go = li.querySelector('a');
            go.href = `live.html?id=${id}`;
            go.textContent = c.finished ? 'دیدن نتایج' : 'جدول زنده';
            if (c.register) go.insertAdjacentHTML('afterend', `<a class="btn line" href="register.html?id=${id}">ثبت‌نام تیم</a>`);
            $('campList').append(li);
        });
        $('camps').hidden = false;
    }).catch(() => {});
})();
