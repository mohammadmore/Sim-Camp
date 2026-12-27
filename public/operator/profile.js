// Profile picture of the signed-in user.

function openProfilePicModal() {
    if (!currentUser) return;
    const modal = document.getElementById('profilePicModal');
    if (!modal) return;
    const nameEl = document.getElementById('modalProfilePicName');
    const urlInput = document.getElementById('profilePicUrlInput');
    const name = (currentUser.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : currentUser.username) || 'کاربر';
    if (nameEl) nameEl.innerText = name;
    const photo = currentUser.profilePic || currentUser.photo || currentUser.avatar || currentUser.image || '';
    if (urlInput) urlInput.value = photo.startsWith('data:') ? '' : photo;
    previewModalProfilePic(photo);
    modal.style.display = 'flex';
    if (typeof refreshIcons === 'function') refreshIcons();
}

function closeProfilePicModal() {
    const modal = document.getElementById('profilePicModal');
    if (modal) modal.style.display = 'none';
}

function previewModalProfilePic(src) {
    const preview = document.getElementById('modalProfilePicPreview');
    if (!preview) return;
    if (src && src.trim()) {
        preview.innerHTML = `<img src="${esc(safeUrl(src.trim()))}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.parentElement.innerHTML='<i data-lucide=\\\'user\\\' style=\\\'width: 42px; height: 42px; opacity: 0.6;\\\'></i>'; refreshIcons();">`;
    } else {
        preview.innerHTML = `<i data-lucide="user" style="width: 42px; height: 42px; opacity: 0.6;"></i>`;
        if (typeof refreshIcons === 'function') refreshIcons();
    }
}

function handleProfilePicFile(input) {
    if (input.files && input.files[0]) {
        const file = input.files[0];
        compressImageFile(file, 256).then(base64 => {
            previewModalProfilePic(base64);
            input._tempBase64 = base64;
        });
    }
}

function saveUserProfilePic() {
    if (!currentUser || !campId) return;
    const fileInput = document.getElementById('profilePicFileInput');
    const urlInput = document.getElementById('profilePicUrlInput');
    let newPic = (fileInput && fileInput._tempBase64) ? fileInput._tempBase64 : (urlInput ? urlInput.value.trim() : '');
    
    currentUser.profilePic = newPic;
    updateHeaderUI();
    updateFjRefereeHeader();
    closeProfilePicModal();

    fetch('/api/user/profile-pic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            campId: campId,
            username: currentUser.username,
            profilePic: newPic
        })
    }).then(jsonOrThrow).then(() => {
        window.showToast('عکس پروفایل با موفقیت ذخیره شد.', 'success');
    }).catch(e => window.showToast('ذخیره عکس پروفایل انجام نشد: ' + e.message, 'error'));
}

function removeUserProfilePic() {
    if (!currentUser || !campId) return;
    const fileInput = document.getElementById('profilePicFileInput');
    const urlInput = document.getElementById('profilePicUrlInput');
    if (fileInput) fileInput._tempBase64 = null;
    if (urlInput) urlInput.value = '';
    currentUser.profilePic = '';
    updateHeaderUI();
    updateFjRefereeHeader();
    closeProfilePicModal();

    fetch('/api/user/profile-pic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            campId: campId,
            username: currentUser.username,
            profilePic: ''
        })
    }).then(jsonOrThrow).catch(e => window.showToast('حذف عکس پروفایل انجام نشد: ' + e.message, 'error'));
}
