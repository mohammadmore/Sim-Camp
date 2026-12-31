// The desk of the head referee: what waits for a decision (marks to approve, referees who disagree,
// appeals) and who is connected. It also warns the moment something new arrives.

const Desk = (() => {
    let people = null, known = null;

    const pending = state => {
        const out = [];
        (state.teams || []).forEach(t => Object.entries(t.judgeStageScores || {}).forEach(([sid, map]) => Object.entries(map || {}).forEach(([key, e]) => {
            if (e && e.pending) out.push({ team: t, stage: (state.stages || []).find(s => s.id === sid) || { id: sid, name: sid }, key, name: e.judgeName || key, score: e.score, prev: e.prev ? e.prev.score : null, at: e.timestamp || 0 });
        })));
        return out.sort((a, b) => a.at - b.at);
    };
    const mark = v => (v === '-' ? 'عدم اتمام' : fmtNum(v, currentNumLang));
    const appeals = state => (Feat.on(state, 'appeals') ? state.varOpen || [] : []);
    const referees = () => (people || []).filter(p => p.role !== 'operator');

    function loadPeople() {
        if (!isManager() || document.hidden) return Promise.resolve();
        return fetch(`/api/presence?id=${campId}`).then(jsonOrThrow).then(d => { people = d.users; Desk.boards = d.boards; render(); window.dispatchEvent(new Event('presence-changed')); }).catch(() => {});
    }
    setInterval(loadPeople, 20000);

    function onState(state) {
        if (!isManager()) return;
        if (!people) { people = []; loadPeople(); }
        const p = pending(state), d = Feat.disagreements(state), a = appeals(state);
        const now = new Set([...p.map(x => `p|${x.team.id}|${x.stage.id}|${x.key}|${x.score}`), ...d.map(x => `d|${x.team.id}|${x.stage.id}|${x.marks.map(m => m.value).join('-')}`), ...a.map(x => 'a|' + x.id)]);
        if (known) {
            const fresh = [...now].filter(k => !known.has(k));
            const kinds = new Set(fresh.map(k => k[0]));
            const text = [];
            if (kinds.has('a')) text.push('اعتراض تازه رسید');
            if (kinds.has('d')) { const x = d.find(y => fresh.includes(`d|${y.team.id}|${y.stage.id}|${y.marks.map(m => m.value).join('-')}`)); text.push(`اختلاف نظر داورها درباره «${x.team.name}» در «${x.stage.name}»`); }
            if (kinds.has('p') && currentUser.role === 'head_referee') text.push('نمره تازه منتظر تأیید است');
            if (text.length) { showToast(text.join('\n'), kinds.has('p') && kinds.size === 1 ? 'success' : 'error'); Inbox.beep(); }
        }
        known = now;
        render();
    }

    // The strip over the scores: always there for the head referee, for the operator only when something waits.
    function render() {
        const el = document.getElementById('opDesk'), s = OPF.state;
        if (!el || !s || !isManager()) return;
        const p = pending(s).length, d = Feat.disagreements(s).length, a = appeals(s).length;
        const refs = referees(), online = refs.filter(r => r.online).length;
        el.hidden = !(currentUser.role === 'head_referee' || p || d || a);
        const tile = (n, icon, label, call, warn) => `<button type="button" class="${n && warn ? 'warn' : ''}" onclick="${call}"><i data-lucide="${icon}"></i><b>${n}</b><span>${label}</span></button>`;
        const num = v => fmtNum(v, currentNumLang);
        const html = `<h2>${currentUser.role === 'head_referee' ? 'میز سرداور' : 'منتظر تصمیم شما'}</h2><div class="desk-tiles">
            ${Feat.on(s, 'approval') || p ? tile(p ? num(p) : num(0), 'stamp', 'نمره منتظر تأیید', "OPF.tool('review')", p) : ''}
            ${tile(num(d), 'git-compare', 'اختلاف نظر داورها', "OPF.tool('review')", d)}
            ${Feat.on(s, 'appeals') ? tile(num(a), 'scale', 'اعتراض باز', "OPF.tool('appeals')", a) : ''}
            ${refs.length ? tile(`${num(online)} از ${num(refs.length)}`, 'wifi', 'داور وصل است', "OPF.tool('judges')", online < refs.length) : ''}</div>`;
        if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; refreshIcons(); }
    }

    function review() {
        const s = OPF.state, p = pending(s), d = Feat.disagreements(s);
        const m = OPF.toolModal('نمره‌های داورها', `
            <section class="manage-section"><h3>منتظر تأیید (${fmtNum(p.length)})</h3>
                ${p.length ? `<div class="manage-row"><button type="button" class="manage-primary" id="rvAll"><i data-lucide="check-check"></i> تأیید همه</button></div>` : `<p class="manage-note">${Feat.on(s, 'approval') ? 'نمره‌ای منتظر نیست.' : 'تأیید نمره‌ها خاموش است و هر نمره همان لحظه حساب می‌شود. از «مدیریت مسابقه ← تنظیمات پیشرفته» روشنش کنید.'}</p>`}
                ${p.map((x, i) => `<div class="rec-row"><i class="op-dot" style="background:${safeColor(x.team.color, '#94a3b8')}"></i><div><b>${esc(x.team.name)}</b><small>${esc(x.stage.name)}، ${esc(x.name)}${x.prev !== null ? `، قبلاً ${esc(mark(x.prev))}` : ''}</small></div>
                    <b class="op-delta" dir="ltr">${esc(mark(x.score))}</b><button type="button" class="manage-primary" data-ok="${i}">تأیید</button><button type="button" class="manage-danger" data-no="${i}">رد</button></div>`).join('')}</section>
            <section class="manage-section"><h3>اختلاف نظر داورها (${fmtNum(d.length)})</h3>
                ${d.map((x, i) => `<div class="rec-row wide"><i class="op-dot" style="background:${safeColor(x.team.color, '#94a3b8')}"></i><div><b>${esc(x.team.name)}</b><small>${esc(x.stage.name)}، فاصله ${fmtNum(Math.round(x.spread * 100) / 100, currentNumLang)}</small>
                    <small>${x.marks.map(k => `${esc(k.name)}: <b>${fmtNum(k.value, currentNumLang)}</b>`).join('، ')}</small></div>
                    <button type="button" data-ask="${i}">پرسیدن از داورها</button><button type="button" data-fix="${i}">دیدن و اصلاح</button></div>`).join('') || '<p class="manage-note">نمره داورها به هم نزدیک است.</p>'}
                <p class="manage-note">وقتی دو داور یا بیشتر به یک تیم نمره‌هایی با فاصله زیاد (بیش از ۲۰٪ میانگین) بدهند، همان لحظه خبر داده می‌شود.</p></section>`);
        const decide = (items, approve, reason) => apiPost(`/api/approve?id=${campId}`, items ? { items, approve, reason } : { all: true, approve }).then(r => {
            currentTeams = r.teams; ensureLogsFormat(currentTeams); OPF.state.teams = r.teams;
            showToast(approve ? 'تأیید شد و در نتیجه آمد.' : 'رد شد و به داور خبر داده شد.', 'success');
            known = null; onState(OPF.state); renderPreviewBoard();
        }).catch(e => showToast(e.message, 'error')).finally(review);
        const item = x => ({ teamId: x.team.id, stageId: x.stage.id, judgeKey: x.key, score: x.score });
        m.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => { b.disabled = true; decide([item(p[b.dataset.ok])], true); });
        m.querySelectorAll('[data-no]').forEach(b => b.onclick = async () => {
            const reason = await uiPrompt('دلیل رد (برای داور فرستاده می‌شود، اختیاری):');
            if (reason !== null) decide([item(p[b.dataset.no])], false, reason.trim());
        });
        const all = m.querySelector('#rvAll');
        // Only the marks shown here: one that arrived meanwhile is not approved unseen.
        if (all) all.onclick = () => { all.disabled = true; decide(p.map(item), true); };
        m.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => {
            const x = d[b.dataset.ask], to = x.marks.map(k => k.key).filter(k => referees().some(r => r.username === k));
            apiPost(`/api/messages?id=${campId}`, { op: 'send', to, text: `نمره شما و داور دیگر برای «${x.team.name}» در «${x.stage.name}» فاصله زیادی دارد. لطفاً دوباره بررسی کنید.` })
                .then(() => { b.textContent = 'فرستاده شد'; b.disabled = true; }).catch(e => showToast(e.message, 'error'));
        });
        m.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => { m.style.display = 'none'; openScoreModal(d[b.dataset.fix].stage.id); });
        refreshIcons();
    }

    return { onState, review, loadPeople, people: () => people || [], render };
})();
