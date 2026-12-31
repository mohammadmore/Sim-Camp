// Messages between the operator / head referee and the referees: a card on the screen when one
// arrives (with vibration and a short sound), answers, and the list of all of them.

const Inbox = (() => {
    let list = [], stamp = null, loading = false, again = false, announced = 0;
    let audio = null;

    // Browsers allow sound only after the first touch of the page.
    document.addEventListener('pointerdown', () => {
        try {
            audio = audio || new (window.AudioContext || window.webkitAudioContext)();
            if (audio.state === 'suspended') audio.resume();
        } catch (e) { /* no sound here */ }
    }, { passive: true });

    function beep() {
        try { if (navigator.vibrate) navigator.vibrate([180, 90, 180]); } catch (e) { /* no vibration here */ }
        if (!audio || audio.state !== 'running') return;
        [[880, 0], [1175, 0.16]].forEach(([f, at]) => {
            const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
            o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            o.connect(g).connect(audio.destination);
            o.start(t);
            o.stop(t + 0.25);
        });
    }

    const lastOther = m => [...m.replies].reverse().find(r => !r.mine) || m;
    const unread = () => list.filter(m => m.unread);
    const time = at => new Date(at).toLocaleTimeString(I18N.locale, { hour: '2-digit', minute: '2-digit' });

    function take(messages) {
        if (!messages) return;
        list = messages;
        const fresh = unread().map(m => lastOther(m).at);
        const newest = Math.max(0, ...fresh);
        if (newest > announced) { announced = newest; beep(); }
        showCard();
        window.dispatchEvent(new Event('inbox-changed'));
    }
    const post = body => apiPost(`/api/messages?id=${campId}`, body).then(r => { take(r.messages); return r; });

    // The state carries only the time of the last message; the messages themselves are fetched when it moves.
    function onState(data) {
        if (data.messagesAt === stamp) return;
        if (loading) { again = true; return; }
        const at = data.messagesAt;
        loading = true;
        fetch(`/api/messages?id=${campId}`).then(jsonOrThrow).then(r => { stamp = at; take(r.messages); }).catch(() => {})
            .finally(() => { loading = false; again = false; });
    }

    function showCard() {
        let el = document.getElementById('inboxCard');
        const waiting = unread();
        if (!waiting.length) { if (el) el.remove(); return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'inboxCard';
            el.className = 'inbox-card';
            el.setAttribute('role', 'alert');
            document.body.appendChild(el);
        }
        const m = waiting[waiting.length - 1], last = lastOther(m); // oldest first: the list is newest first
        const key = m.id + last.at + waiting.length;
        if (el.dataset.key === key) return;
        el.dataset.key = key;
        el.innerHTML = `<div class="inbox-from"><i data-lucide="message-square"></i> <b>${esc(last.name || m.by.name)}</b><time>${time(last.at)}</time></div>
            <p>${esc(last.text)}</p>${last !== m ? `<small>${esc(m.text)}</small>` : ''}
            <div class="inbox-actions"><button type="button" class="manage-primary" data-seen>دیدم</button><button type="button" data-reply>پاسخ</button>
            ${waiting.length > 1 ? `<span>${fmtNum(waiting.length - 1)} پیام دیگر</span>` : ''}</div>`;
        el.querySelector('[data-seen]').onclick = () => {
            m.unread = false;
            showCard();
            post({ op: 'seen', ids: [m.id] }).catch(e => { m.unread = true; showToast(e.message, 'error'); });
        };
        el.querySelector('[data-reply]').onclick = () => reply(m);
        refreshIcons();
    }

    async function reply(m) {
        const text = await uiPrompt(`پاسخ به «${lastOther(m).name || m.by.name}»:`);
        if (!text || !text.trim()) return;
        post({ op: 'reply', messageId: m.id, text: text.trim() }).then(() => { showToast('پاسخ فرستاده شد.', 'success'); refresh(); }).catch(e => showToast(e.message, 'error'));
    }

    // The window with all messages. Managers choose who gets a new one; a referee writes to the managers.
    let people = [], draw = null;
    const refresh = () => { if (draw && document.getElementById('inboxList')) draw(); };
    window.addEventListener('inbox-changed', refresh);

    function open(to) {
        const manager = isManager();
        const m = OPF.toolModal(manager ? 'پیام به داورها' : 'پیام به اپراتور و سرداور', `
            <section class="manage-section">
                ${manager ? '<div class="adv-chips" id="inboxTo"><span class="manage-note">در حال بارگذاری…</span></div>' : ''}
                <textarea id="inboxText" rows="2" class="settings-input" maxlength="300" placeholder="متن پیام"></textarea>
                ${manager ? '' : `<div class="adv-chips">${['در ایستگاه من مشکلی پیش آمده', 'تیم نیامده است', 'به کمک نیاز دارم', 'آماده‌ام'].map(t => `<button type="button" class="adv-chip" data-quick>${t}</button>`).join('')}</div>`}
                <div class="manage-row"><button type="button" class="manage-primary" id="inboxSend"><i data-lucide="send"></i> فرستادن</button></div>
                <p class="manage-note">${manager ? 'پیام با لرزش و صدا روی گوشی داور باز می‌شود تا «دیدم» را بزند. روی تابلو دیده نمی‌شود.' : 'اپراتور و سرداور پیام را همان لحظه می‌بینند.'}</p>
            </section><div id="inboxList"></div>`);
        const nameOf = u => { const p = people.find(x => x.username === u); return p ? p.name : u; };
        draw = () => {
            const refs = people.filter(p => p.role !== 'operator');
            document.getElementById('inboxList').innerHTML = list.map(x => {
                const target = x.to ? (x.to[0] === '@managers' ? 'به اپراتور و سرداور' : 'به ' + x.to.map(nameOf).join('، ')) : 'به همه داورها';
                const readers = manager && x.seen && !(x.to && x.to[0] === '@managers') ? (x.to || refs.map(p => p.username)).filter(u => u !== x.by.username) : [];
                const seen = readers.filter(u => x.seen[u]);
                const waiting = readers.filter(u => !x.seen[u]);
                return `<section class="manage-section inbox-item ${x.unread ? 'unread' : ''}"><div class="inbox-from"><b>${x.mine ? 'شما' : esc(x.by.name)}</b><span>${manager ? esc(target) : ''}</span><time>${time(x.at)}</time></div>
                    <p>${esc(x.text)}</p>
                    ${readers.length ? `<p class="manage-note">${seen.length === readers.length ? '✓ همه دیدند' : `دیده شده: ${fmtNum(seen.length)} از ${fmtNum(readers.length)}${waiting.length <= 6 ? `، هنوز ندیده: ${esc(waiting.map(nameOf).join('، '))}` : ''}`}</p>` : ''}
                    ${x.replies.map(r => `<div class="inbox-reply ${r.mine ? 'mine' : ''}"><b>${r.mine ? 'شما' : esc(r.name)}:</b> ${esc(r.text)} <time>${time(r.at)}</time></div>`).join('')}
                    <button type="button" data-answer="${esc(x.id)}">پاسخ</button></section>`;
            }).join('') || '<p class="manage-note">هنوز پیامی نیست.</p>';
            document.querySelectorAll('#inboxList [data-answer]').forEach(b => b.onclick = () => reply(list.find(x => x.id === b.dataset.answer)));
        };
        if (manager) {
            fetch(`/api/presence?id=${campId}`).then(jsonOrThrow).then(d => {
                people = d.users;
                const box = m.querySelector('#inboxTo');
                if (!box) return;
                box.innerHTML = `<label class="adv-chip"><input type="checkbox" value="" ${to ? '' : 'checked'}>همه داورها</label>` + people.filter(p => p.username !== currentUser.username)
                    .map(p => `<label class="adv-chip"><input type="checkbox" value="${esc(p.username)}" ${to === p.username ? 'checked' : ''}>${esc(p.name)}</label>`).join('');
                const all = box.querySelector('[value=""]');
                box.onchange = e => {
                    if (e.target === all && all.checked) box.querySelectorAll('input').forEach(i => { i.checked = i === all; });
                    else all.checked = !box.querySelector('input:checked:not([value=""])');
                };
                draw();
            }).catch(e => showToast(e.message, 'error'));
        }
        m.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => { m.querySelector('#inboxText').value = b.textContent; m.querySelector('#inboxText').focus(); });
        m.querySelector('#inboxSend').onclick = e => {
            const text = m.querySelector('#inboxText').value.trim();
            if (!text) return m.querySelector('#inboxText').focus();
            const chosen = [...m.querySelectorAll('#inboxTo input:checked')].map(i => i.value).filter(Boolean);
            e.target.disabled = true;
            post({ op: 'send', text, to: chosen }).then(() => { m.querySelector('#inboxText').value = ''; m.dataset.typed = ''; showToast('پیام فرستاده شد.', 'success'); })
                .catch(err => showToast(err.message, 'error')).finally(() => { e.target.disabled = false; });
        };
        draw();
        const ids = unread().map(x => x.id);
        if (ids.length) post({ op: 'seen', ids }).catch(() => {});
    }

    return { onState, open, beep, count: () => unread().length };
})();
