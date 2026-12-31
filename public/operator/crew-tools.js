// Tools of the operator around the people of the camp: the same points for several teams, the small
// board beside the scores, "is everything ready?", and sign-in cards.

const CrewTools = (() => {
    // ---- The same points for several teams ----------------------------------------------------
    function bulk() {
        const tags = sign => (sign < 0 ? currentNegativeTags : currentPositiveTags) || [];
        let sign = 1, id = newClientLogId().replace(/[^A-Za-z0-9]/g, '').slice(-18);
        const m = OPF.toolModal('امتیاز به چند تیم', `
            <div class="manage-row"><button type="button" id="blAll">همه</button><button type="button" id="blNone">هیچ‌کدام</button><b id="blCount"></b></div>
            <div class="adv-chips">${currentTeams.map(t => `<label class="adv-chip"><input type="checkbox" class="bl-team" value="${esc(t.id)}"><i class="op-dot" style="background:${safeColor(t.color, '#94a3b8')}"></i>${esc(t.name)}</label>`).join('')}</div>
            <div class="manage-row bulk-value"><button type="button" class="op-sign" id="blSign" title="مثبت یا منفی">+</button><input type="text" inputmode="decimal" id="blValue" placeholder="امتیاز هر تیم" size="8">
                <select id="blTag"></select><button type="button" class="manage-primary" id="blGo">ثبت</button></div>
            <p class="manage-note">روی تابلو برای این امتیازها انیمیشن بزرگ پخش نمی‌شود. اگر اشتباه شد، «لغو» را بزنید یا از «تاریخچه تغییرات» برگردانید.</p>`);
        const boxes = [...m.querySelectorAll('.bl-team')];
        const count = () => { const n = boxes.filter(b => b.checked).length; m.querySelector('#blCount').textContent = n ? `${fmtNum(n)} تیم` : ''; };
        const drawTags = () => { m.querySelector('#blTag').innerHTML = '<option value="">بدون برچسب</option>' + tags(sign).map(t => `<option>${esc(t)}</option>`).join(''); };
        drawTags();
        boxes.forEach(b => { b.onchange = count; });
        m.querySelector('#blAll').onclick = () => { boxes.forEach(b => { b.checked = true; }); count(); };
        m.querySelector('#blNone').onclick = () => { boxes.forEach(b => { b.checked = false; }); count(); };
        m.querySelector('#blSign').onclick = e => { sign = -sign; e.currentTarget.textContent = sign < 0 ? '−' : '+'; e.currentTarget.classList.toggle('neg', sign < 0); drawTags(); };
        m.querySelector('#blGo').onclick = e => {
            const teamIds = boxes.filter(b => b.checked).map(b => b.value), v = Math.abs(parseFloat(toEnDigits(m.querySelector('#blValue').value)));
            if (!teamIds.length) return showToast('دست‌کم یک تیم را انتخاب کنید.', 'error');
            if (!v) return m.querySelector('#blValue').focus();
            const btn = e.currentTarget;
            btn.disabled = true;
            // The same id is used again after a lost answer, so nothing is counted twice.
            apiPost(`/api/instant_bulk?id=${campId}`, { teamIds, delta: sign * v, tag: m.querySelector('#blTag').value, clientId: id }).then(r => {
                currentTeams = r.teams; ensureLogsFormat(currentTeams); OPF.state.teams = r.teams;
                renderPreviewBoard();
                m.style.display = 'none';
                undoToast(`${sign < 0 ? '−' : '+'}${fmtNum(v, currentNumLang)} برای ${fmtNum(teamIds.length)} تیم ثبت شد`, undoBulk, 10);
            }).catch(err => showToast(err.message, 'error')).finally(() => { btn.disabled = false; });
        };
    }
    function undoBulk() {
        fetch(`/api/audit?id=${campId}`).then(jsonOrThrow).then(d => {
            const e = d.entries.find(x => x.action === 'score_bulk' && x.canUndo && !x.undone);
            if (!e) throw new Error('دیگر قابل برگرداندن نیست؛ از «تاریخچه تغییرات» ببینید.');
            return apiPost(`/api/undo?id=${campId}`, { auditId: e.id });
        }).then(() => showToast('امتیاز گروهی لغو شد.', 'success')).catch(e => showToast(e.message, 'error'));
    }

    // ---- The board as the audience sees it, small, beside the scores -----------------------------
    const wanted = () => { try { return localStorage.getItem('op_preview') === '1'; } catch (e) { return false; } };
    function preview() {
        const el = document.getElementById('opPreview');
        if (!isManager()) return;
        const on = wanted();
        if (el.dataset.on === String(on)) return;
        el.dataset.on = String(on);
        el.innerHTML = `<div class="pv-head"><h2>تابلو الان</h2><button type="button" id="pvToggle" aria-pressed="${on}">${on ? 'بستن' : 'نمایش'}</button></div>` + (on
            ? `<div class="pv-frame"><iframe src="board.html?id=${encodeURIComponent(campId)}&preview=1" title="تابلوی زنده" tabindex="-1" loading="lazy"></iframe></div>` : '');
        el.querySelector('#pvToggle').onclick = () => { try { localStorage.setItem('op_preview', on ? '' : '1'); } catch (e) { return; } preview(); };
        fit();
    }
    // The board is drawn as on a 1280-wide screen and made smaller.
    function fit() {
        const box = document.querySelector('.pv-frame');
        if (box && box.clientWidth) box.style.setProperty('--pv', box.clientWidth / 1280);
    }
    window.addEventListener('resize', fit);

    // ---- "Is everything ready?" ---------------------------------------------------------------
    const GO = {
        settings: ['تنظیمات', () => openSettings()], advanced: ['تنظیمات پیشرفته', () => { openManageModal(); showManageTab('advanced'); }], judges: ['وضعیت داورها', () => OPF.tool('judges')],
        board: ['باز کردن تابلو', () => window.open('board.html?id=' + encodeURIComponent(campId), '_blank', 'noopener')], registrations: ['ثبت‌نام‌ها', () => OPF.tool('registrations')],
        review: ['بررسی', () => OPF.tool('review')], appeals: ['اعتراض‌ها', () => OPF.tool('appeals')], reset: ['بازنشانی', () => { openManageModal(); showManageTab('reset'); }]
    };
    function ready() {
        fetch(`/api/ready?id=${campId}`).then(jsonOrThrow).then(d => {
            const m = OPF.toolModal('همه چیز آماده است؟', Cards.checksHtml(d.checks, Object.keys(GO).reduce((o, k) => Object.assign(o, { [k]: GO[k][0] }), {})) + '<div class="manage-row"><button type="button" id="rdAgain"><i data-lucide="refresh-cw"></i> بررسی دوباره</button></div>');
            m.querySelector('#rdAgain').onclick = ready;
            m.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { m.style.display = 'none'; GO[b.dataset.go][1](); });
        }).catch(e => showToast(e.message, 'error'));
    }

    function cards() {
        fetch(`/api/links?id=${campId}`).then(jsonOrThrow).then(d => Cards.open(d, {
            campId, renew: currentUser.role === 'operator' ? () => apiPost(`/api/links/renew?id=${campId}`).then(cards) : null
        })).catch(e => showToast(e.message, 'error'));
    }
    return { bulk, preview, ready, cards };
})();
