// Camp form: logo, colour picker, team and user pictures.

let colorTarget = null;

function initColorPicker() {
    const grid = document.getElementById('colorGrid');
    COLORS.forEach(color => {
        const swatch = document.createElement('div');
        swatch.className = 'color-swatch';
        swatch.style.backgroundColor = color;
        swatch.onclick = () => selectColor(color);
        grid.appendChild(swatch);
    });
}

initColorPicker();

function openColorPicker(btn) {
    colorTarget = btn;
    document.getElementById('colorPickerModal').style.display = 'flex';
}

function selectColor(color) {
    if (colorTarget) {
        colorTarget.dataset.value = color;
        colorTarget.style.backgroundColor = color;
    }
    document.getElementById('colorPickerModal').style.display = 'none'; if (typeof validateRealTime === 'function') validateRealTime();
}

let logoMode = 'url';

function setLogoMode(mode) {
    logoMode = mode;
    const url = mode === 'url';
    document.getElementById('tabUrlBtn').classList.toggle('active', url);
    document.getElementById('tabUploadBtn').classList.toggle('active', !url);
    document.getElementById('tabUrlBtn').setAttribute('aria-selected', url);
    document.getElementById('tabUploadBtn').setAttribute('aria-selected', !url);
    document.getElementById('logoUrl').style.display = url ? 'block' : 'none';
    document.getElementById('logoFilePick').style.display = url ? 'none' : 'inline-flex';
    updatePreview();
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if(file) {
        compressImageFile(file, 512).then(url => {
            document.getElementById('logoBase64').value = url;
            updatePreview();
        });
    }
}

document.getElementById('logoUrl').addEventListener('input', updatePreview);

function updatePreview() {
    const preview = document.getElementById('logoPreview');
    let src = '';
    if (logoMode === 'url') {
        src = document.getElementById('logoUrl').value;
    } else {
        src = document.getElementById('logoBase64').value;
    }
    if (src) {
        preview.src = src;
        preview.style.display = 'inline-block';
    } else {
        preview.style.display = 'none';
    }
}

function triggerSuperPhotoInput(btn) {
    const fileInput = btn.parentElement.querySelector('.t-photo-file-input');
    if (fileInput) fileInput.click();
}

async function handleSuperPhotoSelected(fileInput, targetSelector) {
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

function clearSuperPhoto(btn) {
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
    // Each picture row has its own thumbnail; the main picture keeps its 16:9 badge.
    const isMain = textInput.classList.contains('t-image');
    const badge = isMain ? '<span class="t-img-badge">16:9</span>' : '';
    if (val) {
        thumb.innerHTML = `<img src="${esc(safeUrl(val))}" onerror="this.style.display='none'">` + badge;
        if (clearBtn) clearBtn.style.display = 'inline-flex';
    } else {
        const isHappy = textInput.classList.contains('t-happy-image');
        const isSad = textInput.classList.contains('t-sad-image');
        if (isHappy) {
            thumb.innerHTML = `<span><i data-lucide="smile"></i></span>`;
        } else if (isSad) {
            thumb.innerHTML = `<span><i data-lucide="frown"></i></span>`;
        } else {
            thumb.innerHTML = `<i data-lucide="image"></i>` + badge;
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

function triggerUserPhotoInput(btn) {
    const fileInput = btn.parentElement.querySelector('.u-photo-file-input');
    if (fileInput) fileInput.click();
}

async function handleUserPhotoSelected(fileInput) {
    if (!fileInput.files || !fileInput.files[0]) return;
    const file = fileInput.files[0];
    try {
        const base64Data = await cropAndResizeToSquare(file, 256);
        const parent = fileInput.parentElement;
        const textInput = parent.querySelector('.u-pic');
        const clearBtn = parent.querySelector('.u-clear-pic-btn');
        if (textInput) {
            textInput.value = base64Data;
            updateUserPicCircle(textInput);
        }
        if (clearBtn) clearBtn.style.display = 'inline-flex';
        if (typeof showToast === 'function') showToast("عکس کاربر با موفقیت تنظیم شد.", "success");
    } catch (err) {
        uiAlert("خطا در تنظیم تصویر: " + err.message);
    } finally {
        fileInput.value = '';
    }
}

function clearUserPhoto(btn) {
    const parent = btn.parentElement;
    const textInput = parent.querySelector('.u-pic');
    if (textInput) {
        textInput.value = '';
        updateUserPicCircle(textInput);
    }
    btn.style.display = 'none';
}

function cropAndResizeToSquare(file, targetSize = 256) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            return reject(new Error('فایل انتخاب شده تصویر نیست.'));
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = targetSize;
                canvas.height = targetSize;
                const ctx = canvas.getContext('2d');
                const minDim = Math.min(img.width, img.height);
                const srcX = (img.width - minDim) / 2;
                const srcY = (img.height - minDim) / 2;
                ctx.drawImage(img, srcX, srcY, minDim, minDim, 0, 0, targetSize, targetSize);
                const webp = canvas.toDataURL('image/webp', 0.8);
                resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.8));
            };
            img.onerror = () => reject(new Error('بارگذاری تصویر با خطا مواجه شد.'));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error('خواندن فایل با خطا مواجه شد.'));
        reader.readAsDataURL(file);
    });
}

function updateUserPicCircle(input) {
    const circle = input.closest('.dynamic-item').querySelector('.u-pic-circle');
    const clearBtn = input.closest('.dynamic-item').querySelector('.u-clear-pic-btn');
    if (!circle) return;
    const url = input.value.trim();
    if (url) {
        circle.innerHTML = `<img src="${esc(safeUrl(url))}" onerror="this.style.display='none'">`;
        if (clearBtn) clearBtn.style.display = 'inline-flex';
    } else {
        circle.innerHTML = `<i data-lucide="user" style="width: 22px; height: 22px; opacity: 0.6;"></i>`;
        if (clearBtn) clearBtn.style.display = 'none';
        if(typeof refreshIcons === 'function') refreshIcons();
    }
}
