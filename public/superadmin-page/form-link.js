// Camp form: the custom link.

const CAMP_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const CAMP_ID_HELP = 'لینک اختصاصی فقط می‌تواند شامل حروف انگلیسی، عدد، خط تیره (-) و زیرخط (_) و بین ۳ تا ۶۴ کاراکتر باشد.';
let customIdTimer = null;

// Persian digits -> Latin, spaces -> "-"
function normalizeCustomId(v) {
    return toEnDigits(v || '').trim().replace(/\s+/g, '-');
}

// url (optional) is shown on its own left-to-right line under the message.
function setCustomIdStatus(text, kind, url) {
    const el = document.getElementById('customIdStatus');
    el.textContent = text;
    if (url) {
        const code = document.createElement('code');
        code.className = 'camp-link-url';
        code.dir = 'ltr';
        code.textContent = url;
        el.appendChild(code);
    }
    el.className = 'custom-id-status' + (kind ? ' ' + kind : '');
}

function showCampLinkMode(existingId) {
    document.getElementById('customIdPrefix').textContent = appUrl('operator.html?id=');
    document.getElementById('customIdSection').style.display = existingId ? 'none' : '';
    document.getElementById('campLinkSection').style.display = existingId ? '' : 'none';
    if (existingId) {
        document.getElementById('campLinkView').textContent = appUrl('operator.html?id=' + existingId);
    } else {
        document.getElementById('customCampId').value = '';
        setCustomIdStatus('خالی بگذارید تا یک لینک تصادفی ساخته شود.', '');
    }
}

function onCustomIdInput() {
    const input = document.getElementById('customCampId');
    const v = normalizeCustomId(input.value);
    if (v !== input.value.trim()) input.value = v;
    clearTimeout(customIdTimer);
    if (!v) return setCustomIdStatus('خالی بگذارید تا یک لینک تصادفی ساخته شود.', '');
    if (!CAMP_ID_RE.test(v)) return setCustomIdStatus(CAMP_ID_HELP, 'bad');
    setCustomIdStatus('در حال بررسی…', '');
    customIdTimer = setTimeout(() => {
        fetch('/superadmin/id_available?id=' + encodeURIComponent(v))
            .then(jsonOrThrow)
            .then(r => {
                if (normalizeCustomId(input.value) !== v) return; // typed on meanwhile
                if (r.available) setCustomIdStatus('✓ این لینک آزاد است:', 'ok', appUrl('operator.html?id=' + v));
                else setCustomIdStatus(r.message || 'این لینک قابل استفاده نیست.', 'bad');
            })
            .catch(() => setCustomIdStatus('بررسی لینک انجام نشد؛ هنگام ذخیره دوباره بررسی می‌شود.', ''));
    }, 400);
}
