// Camp form: field judging mode and tags.

let currentPosTags = ['نظم', 'خلاقیت', 'کار تیمی', 'اخلاق ورزشی'];
let currentNegTags = ['بی‌نظمی', 'تاخیر', 'نقض قوانین', 'رفتار نامناسب'];

// Used by the advanced settings section (tag → skill links) and templates.
window.getFormTags = () => [...new Set([...currentPosTags, ...currentNegTags])];

window.setFormTags = (pos, neg) => { currentPosTags = [...pos]; currentNegTags = [...neg]; renderPosTags(); renderNegTags(); };

function toggleFieldJudgingSettings() {
    const mode = document.getElementById('fieldJudgingMode').value;
    const restrictedSec = document.getElementById('restrictedValuesSection');
    if (restrictedSec) {
        restrictedSec.style.display = mode === 'restricted' ? 'block' : 'none';
    }
}

function renderPosTags() {
    const list = document.getElementById('posTagsList');
    if (!list) return;
    list.innerHTML = '';
    currentPosTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip pos';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="removePosTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function renderNegTags() {
    const list = document.getElementById('negTagsList');
    if (!list) return;
    list.innerHTML = '';
    currentNegTags.forEach((tag, idx) => {
        const chip = document.createElement('span');
        chip.className = 'editable-tag-chip neg';
        chip.innerHTML = `${esc(tag)} <button type="button" class="del-btn" onclick="removeNegTag(${idx})" title="حذف">×</button>`;
        list.appendChild(chip);
    });
}

function addPosTagFromInput() {
    const input = document.getElementById('newPosTagInput');
    const val = input.value.trim();
    if (!val) return;
    if (!currentPosTags.includes(val)) {
        currentPosTags.push(val);
        renderPosTags();
    }
    input.value = '';
}

function addNegTagFromInput() {
    const input = document.getElementById('newNegTagInput');
    const val = input.value.trim();
    if (!val) return;
    if (!currentNegTags.includes(val)) {
        currentNegTags.push(val);
        renderNegTags();
    }
    input.value = '';
}

function removePosTag(idx) {
    currentPosTags.splice(idx, 1);
    renderPosTags();
}

function removeNegTag(idx) {
    currentNegTags.splice(idx, 1);
    renderNegTags();
}
