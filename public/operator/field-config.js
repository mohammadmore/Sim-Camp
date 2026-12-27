// Quick settings of the referee screen: scoring mode, preset values, tags.

// Quick Tag & Mode Config Modal Logic
let quickPosTags = [];

let quickNegTags = [];
let quickFjBase = null;

function openFjTagConfigModal() {
    if (isLocked) {
        showFloatingError("مسابقه قفل است.");
        return;
    }
    quickFjBase = JSON.parse(JSON.stringify({ fieldJudgingMode: currentFieldJudgingMode, fieldJudgingValues: currentFieldJudgingValues, positiveTags: currentPositiveTags, negativeTags: currentNegativeTags }));
    document.getElementById('quickFjMode').value = currentFieldJudgingMode || 'free';
    toggleQuickFjMode();
    const vals = (currentFieldJudgingValues && Array.isArray(currentFieldJudgingValues)) ? currentFieldJudgingValues.join(', ') : '5, 10, 15, 20';
    document.getElementById('quickFjValues').value = vals;
    
    quickPosTags = (currentPositiveTags && Array.isArray(currentPositiveTags) && currentPositiveTags.length > 0) ? [...currentPositiveTags] : ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
    quickNegTags = (currentNegativeTags && Array.isArray(currentNegativeTags) && currentNegativeTags.length > 0) ? [...currentNegativeTags] : ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];
    
    renderQuickPosTags();
    renderQuickNegTags();
    document.getElementById('fjTagConfigModal').style.display = 'flex';
    if (typeof refreshIcons === 'function') refreshIcons();
}

function closeFjTagConfigModal() {
    document.getElementById('fjTagConfigModal').style.display = 'none';
}

function toggleQuickFjMode() {
    const mode = document.getElementById('quickFjMode').value;
    const sec = document.getElementById('quickFjRestrictedSection');
    if (sec) sec.style.display = mode === 'restricted' ? 'block' : 'none';
}

function renderQuickPosTags() {
    const list = document.getElementById('quickPosTagsList');
    if (!list) return;
    list.innerHTML = '';
    quickPosTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip pos';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="quickRemovePosTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function renderQuickNegTags() {
    const list = document.getElementById('quickNegTagsList');
    if (!list) return;
    list.innerHTML = '';
    quickNegTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip neg';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="quickRemoveNegTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function quickAddPosTag() {
    const input = document.getElementById('quickNewPosTag');
    const val = input.value.trim();
    if (!val) return;
    if (!quickPosTags.includes(val)) {
        quickPosTags.push(val);
        renderQuickPosTags();
    }
    input.value = '';
}

function quickAddNegTag() {
    const input = document.getElementById('quickNewNegTag');
    const val = input.value.trim();
    if (!val) return;
    if (!quickNegTags.includes(val)) {
        quickNegTags.push(val);
        renderQuickNegTags();
    }
    input.value = '';
}

function quickRemovePosTag(idx) {
    quickPosTags.splice(idx, 1);
    renderQuickPosTags();
}

function quickRemoveNegTag(idx) {
    quickNegTags.splice(idx, 1);
    renderQuickNegTags();
}

function saveQuickFjConfig() {
    if (isLocked) return;
    const mode = document.getElementById('quickFjMode').value;
    const vals = numberList(document.getElementById('quickFjValues').value).map(x => parseInt(x)).filter(x => !isNaN(x) && x > 0);
    const body = { fieldJudgingMode: mode, fieldJudgingValues: vals.length > 0 ? vals : [5, 10, 15, 20], positiveTags: [...quickPosTags], negativeTags: [...quickNegTags] };

    syncData(body, quickFjBase).then(() => {
        renderFjValueWheel();
        renderFjTags(fjCurrentSign);
        updateFjPreview();
        closeFjTagConfigModal();
        window.showToast("تنظیمات داوری با موفقیت ذخیره شد.", "success");
    }).catch(() => {});
}
