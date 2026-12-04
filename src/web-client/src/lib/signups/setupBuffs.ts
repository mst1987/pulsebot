// Which buffs and boss debuffs a setup has, and who brings them: the icon rows of
// the summary line and the lists in "Details". Worked out here from the raiders as
// they stand (`buffTable` = the version's list with the specs that bring each), so
// a move shows at once, without waiting for the server. Pure.
import type { SetupBuffDef, SetupEditorData, SetupPerson, StoredSetup } from "../../api";
import { getLang } from "../../i18n";
import { classLabel, specClassLabel } from "../wow/wowNames";

/** Somebody who brings a buff; `group` 0 = on the bench or in "Angemeldet". */
export type BuffSource = { userId: string; character: string; classColor: string; group: number };

export type BuffCover = {
    key: string;
    name: string;
    icon: string;
    /** asked for by the raid template */
    required: boolean;
    present: boolean;
    /** who brings it in the groups, by group */
    by: BuffSource[];
    /** who could bring it from the bench or "Angemeldet" */
    waiting: BuffSource[];
    /** the specs it comes from, as words ("Magier", "Schatten-Priester") */
    from: string[];
};

export type SetupCoverage = { raid: BuffCover[]; party: BuffCover[]; debuffs: BuffCover[] };

/** From this many specs on it is the whole class ("Krieger"), below each spec is named. */
const WHOLE_CLASS = 3;

function fromWords(providers: string[]): string[] {
    const byClass = new Map<string, string[]>();
    for (const key of providers) {
        const id = key.split("-")[0];
        byClass.set(id, [...(byClass.get(id) || []), key]);
    }
    return [...byClass.entries()].flatMap(([id, keys]) => (keys.length >= WHOLE_CLASS ? [classLabel(id)] : keys.map((k) => specClassLabel(k))));
}

/** Somebody not in a group brings it with any of their signed characters — that character is named. */
function waitingSource(p: SetupPerson, providers: string[]): BuffSource | null {
    const hit = [p, ...(p.characters || [])].find((c) => providers.includes(c.spec));
    return hit ? { userId: p.userId, character: hit.character, classColor: hit.classColor, group: 0 } : null;
}

/**
 * Raid buffs that take the same slot (Windfury and Grace of Air) need a raider each:
 * with one shaman the second one is not there. Required ones first, as on the server.
 */
function oneProviderEach(defs: SetupBuffDef[], covers: BuffCover[]): BuffCover[] {
    const out = [...covers];
    for (const slot of new Set(defs.map((d) => d.slot).filter(Boolean))) {
        const same = out.map((c, i) => ({ c, i })).filter(({ c, i }) => defs[i].slot === slot && c.present)
            .sort((a, b) => Number(b.c.required) - Number(a.c.required) || a.i - b.i);
        const raiders = new Set(same.flatMap(({ c }) => c.by.map((s) => s.userId))).size;
        for (const { c, i } of same.slice(raiders)) out[i] = { ...c, present: false };
    }
    return out;
}

/**
 * The raid buffs, party buffs and boss debuffs of the version against the groups.
 * A required buff follows the server's check as well: one shaman brings two air
 * totems, but not both at once — then `by` names them and `present` is still false.
 */
export function setupCoverage(data: SetupEditorData, setup: StoredSetup): SetupCoverage {
    const table = data.buffTable || { raid: [], party: [], debuffs: [] };
    const required = new Map(setup.checks.buffs.required.map((b) => [b.key, b.present]));
    const placed = setup.groups.flatMap((g) => g.slots.map((p) => ({ p, group: g.index })));
    const outside = [...(setup.pool || []), ...setup.bench];
    const cover = (def: SetupBuffDef): BuffCover => {
        const by = placed.filter(({ p }) => def.providers.includes(p.spec))
            .map(({ p, group }) => ({ userId: p.userId, character: p.character, classColor: p.classColor, group }));
        return {
            key: def.key,
            name: getLang() === "en" && def.labelEn ? def.labelEn : def.label,
            icon: def.icon,
            required: required.has(def.key),
            present: by.length > 0 && required.get(def.key) !== false,
            by,
            waiting: outside.map((p) => waitingSource(p, def.providers)).filter((s): s is BuffSource => !!s),
            from: fromWords(def.providers),
        };
    };
    return { raid: oneProviderEach(table.raid, table.raid.map(cover)), party: table.party.map(cover), debuffs: table.debuffs.map(cover) };
}

/** The missing ones first (required before the others), the rest in the version's order. */
export function missingFirst(list: BuffCover[]): BuffCover[] {
    const rank = (b: BuffCover) => (b.present ? 2 : b.required ? 0 : 1);
    return [...list].sort((a, b) => rank(a) - rank(b));
}
