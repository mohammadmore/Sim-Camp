// Things around judging for the person who holds the phone: "I am connected" signal, own records
// with cancel, practice without any effect, keeping the screen on, and the plan of turns.

const RefDesk = {
    practising: false,
    awake: false,

    // Called after every sign-in.
    start() {
        try { this.awake = localStorage.getItem('keep_awake') === '1'; } catch (e) { /* off */ }
        keepAwake();
        if (!this.started) {
            this.started = true;
            setInterval(() => this.ping(), 25000);
            document.addEventListener('visibilitychange', () => { if (!document.hidden) this.ping(); });
            window.addEventListener('inbox-changed', () => this.renderTools());
        }
        this.ping();
        this.renderTools();
    },

    async ping() {
        if (!currentUser || document.hidden) return;
        let battery = null;
        try { if (navigator.getBattery) battery = Math.round((await navigator.getBattery()).level * 100); } catch (e) { /* not told */ }
        fetch(`/api/ping?id=${campId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ battery, queued: OfflineQueue.size() }) }).catch(() => {});
    },

    renderTools() {
        const el = document.getElementById('fjTools');
        if (!currentUser) return;
        const n = Inbox.count();
        const html = `<button type="button" onclick="RefDesk.records()"><i data-lucide="list-checks"></i> ثبت‌های من</button>
            <button type="button" onclick="Inbox.open()"><i data-lucide="message-square"></i> پیام${n ? ` <b class="ctl-badge">${fmtNum(n)}</b>` : ''}</button>
            ${(currentTurns() || []).length ? '<button type="button" onclick="RefDesk.turns()"><i data-lucide="calendar-clock"></i> نوبت‌ها</button>' : ''}
            ${this.practising ? '' : '<button type="button" onclick="RefDesk.startPractice()"><i data-lucide="graduation-cap"></i> تمرین</button>'}
            ${navigator.wakeLock ? `<button type="button" aria-pressed="${this.awake}" class="${this.awake ? 'on' : ''}" onclick="RefDesk.toggleAwake()"><i data-lucide="sun"></i> روشن ماندن صفحه</button>` : ''}`;
        if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; refreshIcons(); }
    },

    toggleAwake() {
        this.awake = !this.awake;
        try { localStorage.setItem('keep_awake', this.awake ? '1' : ''); } catch (e) { /* only now */ }
        keepAwake();
        this.renderTools();
        showToast(this.awake ? 'تا وقتی این صفحه باز است، نمایشگر خاموش نمی‌شود.' : 'نمایشگر مثل همیشه خاموش می‌شود.', 'success');
    },

    // ---- Own records -------------------------------------------------------------------------
    records() {
        const me = currentUser.username, fj = b => b && b.clientLogId;
        const queued = OfflineQueue.items().filter(x => x.url.includes('id=' + campId));
        const rows = [];
        currentTeams.forEach(t => (t.scoreLogs || []).forEach(l => {
            if (l && l.user && l.user.username === me && (l.type === 'instant' || l.type === 'cancelled')) rows.push({ at: l.createdAt || l.timestamp || 0, team: t, log: l });
        }));
        queued.filter(x => fj(x.body)).forEach(x => {
            const team = currentTeams.find(t => t.id === x.body.teamId);
            if (team) rows.push({ at: x.at || Date.now(), team, queued: true, log: { id: x.body.clientLogId, value: x.body.delta, tag: x.body.tag, type: 'instant' } });
        });
        rows.sort((a, b) => b.at - a.at);
        const marks = [];
        OPF.visibleStages(currentStages).forEach(st => currentTeams.forEach(t => {
            const e = ((t.judgeStageScores || {})[st.id] || {})[me];
            if (e) marks.push({ st, t, e });
        }));
        const waitingMarks = queued.filter(x => !fj(x.body)).length;
        const live = rows.filter(r => r.log.type === 'instant');
        const time = at => new Date(at).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' });
        const m = OPF.toolModal('ثبت‌های من', `
            <p class="manage-note">${fmtNum(live.length)} امتیاز میدانی و ${fmtNum(marks.length)} نمره مرحله ثبت کرده‌اید.${waitingMarks ? ` ${fmtNum(waitingMarks)} نمره مرحله در صف ارسال است.` : ''}</p>
            <section class="manage-section"><h3>امتیازهای میدانی</h3>${rows.slice(0, 100).map(({ team, log, at, queued }) => {
                const v = scoreNum(log.value), off = log.type === 'cancelled';
                return `<div class="rec-row ${off ? 'off' : ''}"><i class="op-dot" style="background:${safeColor(team.color, '#94a3b8')}"></i>
                    <div><b>${esc(team.name)}</b><small>${time(at)}${log.tag ? '، ' + esc(log.tag) : ''}${queued ? '، در صف ارسال' : ''}${off ? '، لغو شده' : ''}</small></div>
                    <b class="op-delta ${v < 0 ? 'neg' : ''}" dir="ltr">${v < 0 ? '−' : '+'}${fmtNum(Math.abs(v), currentNumLang)}</b>
                    ${off || (isLocked && !queued) ? '' : `<button type="button" data-cancel="${esc(log.id)}" data-text="${esc(team.name)}">لغو</button>`}</div>`;
            }).join('') || '<p class="manage-note">هنوز امتیاز میدانی ثبت نکرده‌اید.</p>'}</section>
            <section class="manage-section"><h3>نمره‌های مراحل</h3>${marks.map(({ st, t, e }) => `<div class="rec-row"><i class="op-dot" style="background:${safeColor(t.color, '#94a3b8')}"></i>
                <div><b>${esc(t.name)}</b><small>${esc(st.name)}${e.pending ? '، منتظر تأیید سرداور' : (e.approvedBy ? '، تأیید شده' : '')}</small></div>
                <b class="op-delta" dir="ltr">${e.dnf || e.score === '-' ? '−' : fmtNum(e.score, currentNumLang)}</b>
                <button type="button" data-stage="${esc(st.id)}">اصلاح</button></div>`).join('') || '<p class="manage-note">هنوز نمره مرحله‌ای ثبت نکرده‌اید.</p>'}</section>`);
        m.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
            if (!await uiConfirm(`این امتیاز «${b.dataset.text}» لغو شود؟`, { ok: 'لغو امتیاز', danger: true })) return;
            const id = b.dataset.cancel;
            const done = () => { removeLocalScore(id); showToast('امتیاز لغو شد.', 'success'); this.records(); };
            if (OfflineQueue.cancel(id)) return done();
            apiPost(`/api/undo_instant?id=${campId}`, { logId: id }).then(done).catch(e => showToast('لغو امتیاز انجام نشد: ' + e.message, 'error'));
        });
        m.querySelectorAll('[data-stage]').forEach(b => b.onclick = () => {
            m.style.display = 'none';
            if (document.getElementById('fieldJudgingModal').style.display !== 'flex') openFieldJudging();
            currentJudgingStageId = b.dataset.stage;
            switchJudgingTab('stages');
        });
        refreshIcons();
    },

    // ---- Practice ----------------------------------------------------------------------------
    // Everything works as usual, but nothing leaves this phone; afterwards the real scores are back.
    startPractice() {
        if (Object.values(fjDrafts).some(d => !d.queued)) return showToast('اول نمره‌های نوشته‌شده را ثبت کنید، بعد تمرین را شروع کنید.', 'error');
        this.real = JSON.stringify({ teams: currentTeams, locked: isLocked });
        this.fakes = new Set();
        this.practising = true;
        isLocked = false;
        this.redraw();
        showToast('تمرین شروع شد. هر چه می‌خواهید امتحان کنید؛ هیچ امتیازی ثبت نمی‌شود.', 'success');
    },
    stopPractice() {
        const real = JSON.parse(this.real);
        this.practising = false;
        Object.keys(fjDrafts).forEach(k => delete fjDrafts[k]);
        document.querySelectorAll('.undo-toast').forEach(t => t.remove());
        currentTeams = real.teams;
        isLocked = real.locked;
        lastPollEtag = null; // the next poll brings what happened meanwhile
        this.redraw();
        showToast('تمرین تمام شد. از حالا امتیازها واقعی ثبت می‌شوند.', 'success');
    },
    redraw() {
        document.getElementById('fjPractice').hidden = !this.practising;
        syncFjLock();
        resetFjGrid();
        switchJudgingTab(currentJudgingTab);
        this.renderTools();
    },
    // What the server would have answered.
    pretend(url, body) {
        const teams = JSON.parse(JSON.stringify(currentTeams));
        if (url.startsWith('/api/instant')) {
            this.fakes.add(body.clientLogId);
            const t = currentTeams.find(x => x.id === body.teamId);
            if (t) t.scoreLogs.push({ id: body.clientLogId, type: 'instant', value: body.delta, tag: body.tag, createdAt: Date.now(), user: currentUser });
            return { success: true };
        }
        const scores = body.singleScore ? { [body.singleScore.teamId]: body.singleScore.score } : Object.assign({}, body.scores);
        const bd = body.singleScore ? { [body.singleScore.teamId]: body.singleScore.breakdown } : body.breakdown || {};
        const stage = currentStages.find(s => s.id === body.stageId) || {};
        Object.keys(bd).forEach(id => {
            if (bd[id]) scores[id] = Math.round((stage.criteria || []).reduce((sum, c) => sum + (bd[id][c.id] || 0) * (c.weight || 1), 0) * 100) / 100;
        });
        teams.forEach(t => {
            if (scores[t.id] === undefined) return;
            const map = t.judgeStageScores[body.stageId] = t.judgeStageScores[body.stageId] || {};
            map[currentUser.username] = { judgeName: displayUserName(currentUser), judgeRole: currentUser.role, score: scores[t.id], dnf: scores[t.id] === '-', criteria: bd[t.id] || undefined, timestamp: Date.now() };
        });
        return { success: true, teams };
    },

    // ---- Turns ---------------------------------------------------------------------------------
    turns() { OPF.toolModal('برنامه نوبت‌ها', `<p class="manage-note">نوبت‌های مرحله‌هایی که به شما سپرده شده است:</p>${Feat.turnsHtml(OPF.state, currentTurns())}`); }
};

// Turns that concern this person (a referee with assigned stages sees only those).
function currentTurns() {
    const all = (OPF.state && OPF.state.turns) || [];
    const stages = new Set(OPF.visibleStages(currentStages).map(s => s.id)), teams = new Set(OPF.visibleTeams(currentTeams).map(t => t.id));
    return all.filter(t => (!t.stageId || stages.has(t.stageId)) && (!t.teamIds.length || t.teamIds.some(id => teams.has(id))));
}

// Practice answers in place of the server; scores that already wait in the real queue are left alone.
(() => {
    const send = OfflineQueue.send, cancel = OfflineQueue.cancel;
    OfflineQueue.send = (url, body, label) => (RefDesk.practising ? Promise.resolve(RefDesk.pretend(url, body)) : send(url, body, label));
    OfflineQueue.cancel = id => {
        if (!RefDesk.practising) return cancel(id);
        if (!RefDesk.fakes.has(id)) return false;
        // Whoever cancels takes the points back itself; the record is marked right after that.
        setTimeout(() => currentTeams.forEach(t => (t.scoreLogs || []).forEach(l => { if (l.id === id) l.type = 'cancelled'; })));
        return true;
    };
})();
