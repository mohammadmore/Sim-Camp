// The plan of turns: which team is at which stage, when and where. Made automatically (every team
// visits every stage) or line by line; teams, referees and the public page show it.

const TurnsTool = (() => {
    let rows = [];
    // A day of the coming two weeks (in the user's own calendar) and a time.
    const midnight = at => new Date(at).setHours(0, 0, 0, 0);
    const pad = n => String(n).padStart(2, '0');
    function whenHtml(at, name) {
        const today = midnight(Date.now()), days = Array.from({ length: 15 }, (_, i) => new Date(new Date(today).setDate(new Date(today).getDate() + i)).getTime());
        if (!days.includes(midnight(at))) days.unshift(midnight(at));
        const d = new Date(at);
        return `<span class="turn-when"><select data-day aria-label="روز">${days.map(x => `<option value="${x}" ${x === midnight(at) ? 'selected' : ''}>${esc(x === today ? 'امروز' : new Date(x).toLocaleDateString(I18N.locale, { weekday: 'long', day: 'numeric', month: 'long' }))}</option>`).join('')}</select><input type="time" data-time value="${pad(d.getHours())}:${pad(d.getMinutes())}" aria-label="${name}"></span>`;
    }
    function whenOf(el) {
        const [h, min] = el.querySelector('[data-time]').value.split(':').map(Number);
        if (!isFinite(h) || !isFinite(min)) return 0;
        return new Date(Number(el.querySelector('[data-day]').value)).setHours(h, min, 0, 0);
    }
    const val = (m, sel) => Math.round(parseFloat(toEnDigits(m.querySelector(sel).value)) || 0);

    function open() {
        rows = JSON.parse(JSON.stringify((OPF.state && OPF.state.turns) || []));
        const start = new Date();
        start.setMinutes(Math.ceil((start.getMinutes() + 1) / 15) * 15, 0, 0);
        const chips = (list, cls) => `<div class="adv-chips">${list.map(x => `<label class="adv-chip"><input type="checkbox" class="${cls}" value="${esc(x.id)}" checked>${esc(x.name)}</label>`).join('')}</div>`;
        const m = OPF.toolModal('برنامه نوبت‌ها', `
            <p class="manage-note">هر تیم در صفحه خودش نوبت بعدی، ساعت و محل را می‌بیند؛ داورها و صفحه مخاطبان هم همین برنامه را نشان می‌دهند.</p>
            <details class="manage-section" ${rows.length ? '' : 'open'}><summary>ساخت خودکار برنامه</summary>
                <div class="turn-form">
                    <div id="tnStart">شروع ${whenHtml(start.getTime(), 'ساعت شروع')}</div>
                    <label>هر نوبت (دقیقه) <input type="text" inputmode="numeric" id="tnLen" value="15"></label>
                    <label>فاصله بین نوبت‌ها (دقیقه) <input type="text" inputmode="numeric" id="tnGap" value="5"></label>
                    <label>چند تیم با هم <input type="text" inputmode="numeric" id="tnGroup" value="1"></label>
                </div>
                <p class="manage-note">مرحله‌ها (و محل برگزاری هر کدام)</p>
                ${currentStages.map(s => `<div class="manage-row turn-place"><label class="adv-chip"><input type="checkbox" class="tn-stage" value="${esc(s.id)}" checked>${esc(s.name)}</label><input type="text" class="tn-place" data-stage="${esc(s.id)}" maxlength="80" placeholder="محل (اختیاری)" value="${esc((rows.find(r => r.stageId === s.id) || {}).place || '')}"></div>`).join('')}
                <p class="manage-note">تیم‌ها</p>${chips(currentTeams, 'tn-team')}
                <div class="manage-row"><button type="button" class="manage-primary" id="tnPlan"><i data-lucide="wand-sparkles"></i> ساختن برنامه</button></div>
            </details>
            <div id="tnRows"></div>
            <div class="manage-row"><button type="button" id="tnAdd">+ نوبت دستی</button><button type="button" class="manage-primary" id="tnSave">ذخیره و نمایش به تیم‌ها</button>${rows.length ? '<button type="button" class="manage-danger" id="tnClear">حذف برنامه</button>' : ''}</div>`);
        m.querySelector('#tnPlan').onclick = async () => {
            if (rows.length && !await uiConfirm('برنامه فعلی با برنامه تازه عوض شود؟ (تا «ذخیره» را نزنید چیزی تغییر نمی‌کند)')) return;
            const places = {};
            m.querySelectorAll('.tn-place').forEach(i => { places[i.dataset.stage] = i.value.trim(); });
            apiPost(`/api/turns?id=${campId}`, {
                op: 'plan', startAt: whenOf(m.querySelector('#tnStart')), durationMin: val(m, '#tnLen'), gapMin: val(m, '#tnGap'), groupSize: val(m, '#tnGroup'),
                stageIds: [...m.querySelectorAll('.tn-stage:checked')].map(i => i.value), teamIds: [...m.querySelectorAll('.tn-team:checked')].map(i => i.value), places
            }).then(r => { rows = r.turns; draw(m); m.querySelector('details').open = false; }).catch(e => showToast(e.message, 'error'));
        };
        m.querySelector('#tnAdd').onclick = () => {
            const last = rows[rows.length - 1];
            rows.push({ at: last ? last.at + ((last.durationMin || 15) + 5) * 60000 : start.getTime(), durationMin: last ? last.durationMin : 15, stageId: currentStages[0] ? currentStages[0].id : null, teamIds: [], place: '' });
            draw(m);
        };
        m.querySelector('#tnSave').onclick = () => {
            const empty = rows.findIndex(r => !r.at || !(r.teamIds.length || r.stageId));
            if (empty >= 0) return showToast(`نوبت ${fmtNum(empty + 1)} ساعت یا تیم ندارد.`, 'error');
            save(m, rows);
        };
        const clear = m.querySelector('#tnClear');
        if (clear) clear.onclick = async () => await uiConfirm('برنامه نوبت‌ها حذف شود؟', { danger: true, ok: 'حذف' }) && save(m, []);
        draw(m);
    }

    function save(m, turns) {
        apiPost(`/api/turns?id=${campId}`, { op: 'save', turns }).then(r => {
            OPF.state.turns = r.turns;
            m.style.display = 'none';
            showToast(turns.length ? 'برنامه ذخیره شد و تیم‌ها آن را می‌بینند.' : 'برنامه حذف شد.', 'success');
        }).catch(e => showToast(e.message, 'error'));
    }

    function draw(m) {
        const box = m.querySelector('#tnRows');
        box.innerHTML = rows.length ? `<h3>${fmtNum(rows.length)} نوبت</h3>` + rows.map((r, i) => `<div class="turn-edit" data-i="${i}">
            ${whenHtml(r.at || Date.now(), 'ساعت شروع')}
            <input type="text" inputmode="numeric" data-k="durationMin" value="${r.durationMin || ''}" size="3" aria-label="مدت (دقیقه)" title="مدت (دقیقه)">
            <select data-k="stageId" aria-label="مرحله"><option value="">— بدون مرحله —</option>${currentStages.map(s => `<option value="${esc(s.id)}" ${s.id === r.stageId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
            <button type="button" data-teams>${esc(r.teamIds.map(id => (currentTeams.find(t => t.id === id) || {}).name).filter(Boolean).join('، ') || 'انتخاب تیم')}</button>
            <input type="text" data-k="place" value="${esc(r.place || '')}" maxlength="80" placeholder="محل" aria-label="محل">
            <button type="button" class="manage-danger" data-del aria-label="حذف نوبت">✕</button></div>`).join('') : '<p class="manage-note">هنوز نوبتی نیست.</p>';
        box.querySelectorAll('.turn-edit').forEach(el => {
            const r = rows[el.dataset.i];
            el.querySelectorAll('[data-k]').forEach(i => i.onchange = () => {
                const k = i.dataset.k;
                r[k] = k === 'durationMin' ? parseInt(toEnDigits(i.value), 10) || null : k === 'stageId' ? i.value || null : i.value.trim();
            });
            el.querySelector('.turn-when').onchange = () => { r.at = whenOf(el); };
            el.querySelector('[data-del]').onclick = () => { rows.splice(el.dataset.i, 1); draw(m); };
            el.querySelector('[data-teams]').onclick = () => {
                const open = el.nextElementSibling && el.nextElementSibling.matches('.turn-teams');
                box.querySelectorAll('.turn-teams').forEach(x => x.remove());
                if (open) return;
                el.insertAdjacentHTML('afterend', `<div class="adv-chips turn-teams">${currentTeams.map(t => `<label class="adv-chip"><input type="checkbox" value="${esc(t.id)}" ${r.teamIds.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</div>`);
                el.nextElementSibling.onchange = e => {
                    r.teamIds = [...e.currentTarget.querySelectorAll('input:checked')].map(x => x.value);
                    el.querySelector('[data-teams]').textContent = r.teamIds.map(id => currentTeams.find(t => t.id === id).name).join('، ') || 'انتخاب تیم';
                };
            };
        });
    }
    return { open };
})();
