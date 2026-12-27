// Settings window: logo, team pictures and the colour picker.

// Color Picker Logic
let colorTarget = null;

const grid = document.getElementById('colorGrid');

if (grid) {
    COLORS.forEach(color => {
        const swatch = document.createElement('div');
        swatch.className = 'color-swatch';
        swatch.style.backgroundColor = color;
        swatch.onclick = () => selectColor(color);
        grid.appendChild(swatch);
    });
}

function openColorPicker(btn) { colorTarget = btn; document.getElementById('colorPickerModal').style.display = 'flex'; }

function selectColor(color) { if (colorTarget) { colorTarget.dataset.value = color; colorTarget.style.backgroundColor = color; } document.getElementById('colorPickerModal').style.display = 'none'; if (typeof validateRealTime === 'function') validateRealTime(); }

let logoMode = 'url';

function setLogoMode(mode) {
    logoMode = mode;
    if (mode === 'url') {
        document.getElementById('tabUrlBtn').classList.add('active'); document.getElementById('tabUploadBtn').classList.remove('active');
        document.getElementById('editLogoUrl').style.display = 'block'; document.getElementById('editLogoFile').style.display = 'none';
    } else {
        document.getElementById('tabUrlBtn').classList.remove('active'); document.getElementById('tabUploadBtn').classList.add('active');
        document.getElementById('editLogoUrl').style.display = 'none'; document.getElementById('editLogoFile').style.display = 'block';
    }
    updatePreview();
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if(file) {
        compressImageFile(file, 512).then(url => { document.getElementById('editLogoBase64').value = url; updatePreview(); });
    }
}

document.getElementById('editLogoUrl').addEventListener('input', updatePreview);

function updatePreview() {
    const preview = document.getElementById('editLogoPreview');
    let src = logoMode === 'url' ? document.getElementById('editLogoUrl').value : document.getElementById('editLogoBase64').value;
    if (src) { preview.src = src; preview.style.display = 'inline-block'; } else preview.style.display = 'none';
}

function triggerCustomPhotoInput(btn) {
    const fileInput = btn.parentElement.querySelector('.t-photo-file-input');
    if (fileInput) fileInput.click();
}

async function handleCustomPhotoSelected(fileInput, targetSelector) {
    if (!fileInput.files || !fileInput.files[0]) return;
    const file = fileInput.files[0];
    try {
        const base64Data = await cropAndResizeTo16x9(file);
        const row = fileInput.parentElement;
        const textInput = row.querySelector(targetSelector);
        const clearBtn = row.querySelector('.t-clear-img-btn');
        if (textInput) {
            textInput.value = base64Data;
            updateTeamImgThumb(textInput);
        }
        if (clearBtn) clearBtn.style.display = 'inline-flex';
        if (typeof showToast === 'function') showToast("عکس ۱۶:۹ با موفقیت تنظیم شد.", "success");
    } catch (err) {
        uiAlert("خطا در تنظیم تصویر: " + err.message);
    } finally {
        fileInput.value = '';
    }
}

function clearCustomPhoto(btn) {
    const row = btn.parentElement;
    const textInput = row.querySelector('input[type="text"]');
    if (textInput) {
        textInput.value = '';
        updateTeamImgThumb(textInput);
    }
    btn.style.display = 'none';
}

function updateTeamImgThumb(textInput) {
    const row = textInput.parentElement;
    const thumb = row.querySelector('.t-img-thumb');
    const clearBtn = row.querySelector('.t-clear-img-btn');
    if (!thumb) return;
    const val = textInput.value.trim();
    if (val) {
        thumb.innerHTML = `<img src="${esc(safeUrl(val))}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.style.display='none'">`;
        if (clearBtn) clearBtn.style.display = 'inline-flex';
    } else {
        const isHappy = textInput.classList.contains('t-happy-image');
        const isSad = textInput.classList.contains('t-sad-image');
        if (isHappy) {
            thumb.innerHTML = `<span style="font-size: 13px;"><i data-lucide="smile"></i></span>`;
        } else if (isSad) {
            thumb.innerHTML = `<span style="font-size: 13px;"><i data-lucide="frown"></i></span>`;
        } else {
            thumb.innerHTML = `<i data-lucide="image" style="width: 14px; height: 14px; opacity: 0.5;"></i>`;
        }
        if (clearBtn) clearBtn.style.display = 'none';
        if (typeof refreshIcons === 'function') refreshIcons();
    }
}

function cropAndResizeTo16x9(file, targetW = 640, targetH = 360) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            return reject(new Error('فایل انتخاب شده تصویر نیست.'));
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');

                const targetRatio = targetW / targetH;
                const imgRatio = img.width / img.height;

                let srcX = 0, srcY = 0, srcW = img.width, srcH = img.height;

                if (imgRatio > targetRatio) {
                    srcW = img.height * targetRatio;
                    srcX = (img.width - srcW) / 2;
                } else {
                    srcH = img.width / targetRatio;
                    srcY = (img.height - srcH) / 2;
                }

                ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, targetW, targetH);
                // WebP where supported keeps the camp document small.
                const webp = canvas.toDataURL('image/webp', 0.75);
                resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.75));
            };
            img.onerror = () => reject(new Error('بارگذاری تصویر با خطا مواجه شد.'));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error('خواندن فایل با خطا مواجه شد.'));
        reader.readAsDataURL(file);
    });
}
