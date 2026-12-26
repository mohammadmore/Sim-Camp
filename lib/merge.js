// Three-way merge of a settings form: what the form showed when it was opened (base), what was sent,
// and what is stored now. Only what this person actually changed is applied, so two managers with
// the form open never delete or overwrite each other's work.
import { isPlainObject } from './campLogic.js';
import { stableStringify } from './campRepo.js';

const same = (a, b) => stableStringify(a ?? '') === stableStringify(b ?? '');

// Lists of { id, ... }: teams, stages, users.
export function mergeList(base, sent, stored) {
    const b = new Map(base.map(x => [x.id, x])), s = new Map(stored.map(x => [x.id, x]));
    const sentIds = new Set(sent.map(x => x && x.id));
    const out = [];
    for (const item of sent) {
        const was = item && b.get(item.id), now = item && s.get(item.id);
        if (!was) { out.push(now ? { ...now, ...item } : item); continue; }
        if (!now) continue; // someone else deleted it meanwhile
        const next = { ...now };
        for (const k of Object.keys(item)) if (!same(item[k], was[k])) next[k] = item[k];
        out.push(next);
    }
    for (const item of stored) if (!sentIds.has(item.id) && !b.has(item.id)) out.push(item); // added by someone else
    return out;
}

// form: the request body. stored: values as the form would see them now. Returns the body to apply.
export function mergeForm(form, stored, listKeys) {
    if (!isPlainObject(form.base)) return { ...form, base: undefined };
    const out = { ...form, base: undefined };
    for (const [k, was] of Object.entries(form.base)) {
        if (form[k] === undefined) continue;
        if (listKeys.includes(k)) {
            if (Array.isArray(was) && Array.isArray(form[k]) && Array.isArray(stored[k])) out[k] = mergeList(was, form[k], stored[k]);
        } else if (same(form[k], was)) out[k] = stored[k];
    }
    return out;
}
