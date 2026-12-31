// The results as a ready picture (1080 × 1350) for stories, channels and messengers; drawn on the device.
(function () {
    const W = 1080, H = 1350, ROWS = 8;

    const load = src => new Promise(resolve => {
        const url = src ? new URL(safeUrl(src) || 'x:', location.href) : null;
        // Only pictures of this site: a foreign one would lock the canvas.
        if (!url || (url.origin !== location.origin && url.protocol !== 'data:')) return resolve(null);
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url.href;
    });

    async function draw(state) {
        const c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = W; c.height = H;
        const family = 'Vazirmatn, Tahoma, sans-serif', N = v => fmtNum(v, state.numLang);
        await Promise.all([400, 700, 900].map(w => document.fonts.load(`${w} 40px Vazirmatn`, '\u0633\u0644\u0627\u0645').catch(() => null)));
        const logo = await load(state.logo);
        const rtl = I18N.pageDir(state.dir) !== 'ltr';
        g.direction = rtl ? 'rtl' : 'ltr';
        g.textBaseline = 'middle';
        // x counted from the reading side, so one layout serves both directions.
        const X = x => (rtl ? W - x : x), START = rtl ? 'right' : 'left', END = rtl ? 'left' : 'right';
        const text = (s, x, y, size, weight, color, align, max) => {
            g.fillStyle = color; g.textAlign = align;
            let px = size;
            do { g.font = `${weight} ${px}px ${family}`; px -= 2; } while (max && g.measureText(s).width > max && px > size * 0.62);
            let out = String(s);
            while (max && out.length > 2 && g.measureText(out + (out === s ? '' : '…')).width > max) out = out.slice(0, -1);
            g.fillText(out === String(s) ? out : out + '…', x, y);
        };
        const box = (x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(rtl ? W - x - w : x, y, w, h, r); g.fillStyle = fill; g.fill(); };

        const bg = g.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#4facfe'); bg.addColorStop(0.5, '#a18cd1'); bg.addColorStop(1, '#fbc2eb');
        g.fillStyle = bg; g.fillRect(0, 0, W, H);

        let room = W - 144;
        if (logo) {
            const k = Math.min(190 / logo.width, 130 / logo.height), w = logo.width * k, h = logo.height * k;
            g.drawImage(logo, rtl ? 72 : W - 72 - w, 72 + (130 - h) / 2, w, h);
            room -= w + 32;
        }
        text(state.title || '', X(72), 112, 60, 900, '#0f172a', START, room);
        const date = new Date().toLocaleDateString(I18N.locale, { year: 'numeric', month: 'long', day: 'numeric' });
        text([state.orgName, date].filter(Boolean).join(rtl ? '، ' : ', '), X(72), 184, 32, 400, '#0f172a', START, room);

        const teams = [...state.teams].sort((a, b) => b.score - a.score), ranks = Feat.rankMap(state.teams), list = teams.slice(0, ROWS);
        const top = 262, h = Math.min(168, (H - top - 130) / list.length), pad = 14;
        list.forEach((t, i) => {
            const y = top + i * h, bh = h - pad, mid = y + bh / 2 + 3, first = ranks[t.id] === 1;
            box(72, y, W - 144, bh, 24, first ? '#ffffff' : 'rgba(255,255,255,0.66)');
            g.save();
            g.beginPath(); g.roundRect(72, y, W - 144, bh, 24); g.clip();
            box(72, y, 18, bh, 0, safeColor(t.color, '#3b82f6'));
            g.restore();
            text(N(ranks[t.id]), X(142), mid, 44, 900, '#0f172a', 'center');
            text(t.name, X(200), mid, 42, first ? 900 : 700, '#0f172a', START, 560);
            text(N(t.score), X(W - 108), mid, 50, 900, '#0f172a', END, 180);
        });
        const more = teams.length - list.length;
        text([state.locked ? 'نتایج نهایی' : 'نتایج تا این لحظه', more > 0 ? `و ${N(more)} تیم دیگر` : ''].filter(Boolean).map(s => I18N.t(s)).join(rtl ? '، ' : ', '), X(72), H - 66, 32, 700, '#0f172a', START, W - 144);
        return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('ساخت تصویر انجام نشد.'))), 'image/png'));
    }

    // Phones: the share sheet of the device; elsewhere the file is downloaded.
    async function share(state) {
        try {
            const file = new File([await draw(state)], 'results.png', { type: 'image/png' });
            if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
                try { return await navigator.share({ files: [file], title: state.title || '' }); }
                catch (e) { if (e.name === 'AbortError') return; } // closed by the person; anything else: download
            }
            const a = document.createElement('a');
            a.href = URL.createObjectURL(file);
            a.download = file.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            showToast('تصویر نتایج ذخیره شد.', 'success');
        } catch (e) { showToast('ساخت تصویر انجام نشد.', 'error'); }
    }
    window.ShareImage = { draw, share };
})();
