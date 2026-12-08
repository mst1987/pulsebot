// "Gearcheck" and "Raidvorbereitung" on a character's tab of "Mein Profil"
// (pages/profile/GearCheckParts.tsx), the logic without React: names in the
// menu language, which slots already fit, the alternatives of one line and the
// Discord text of the raid preparation - the lines of the bot's /gearcheck
// (commands/profile/gearcheck.js `prepLines`) in plain text, so a raider can paste it.
import type { DeEn, GearCheck, GearCheckEnchant, GearCheckEnchantRef, PrepGroup, PrepItem } from "../../api";
import { getLang, t } from "../../i18n";
import { SLOT_LABELS } from "../roster/rosterView";

/** The slots in character-sheet order (as the armory and the bot list them). */
export const SLOT_ORDER = [
    "HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "SHIRT", "TABARD", "WRIST", "HANDS", "WAIST", "LEGS", "FEET",
    "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "MAIN_HAND", "OFF_HAND", "RANGED",
];

/** The kinds of the raid preparation in reading order (services/characters/raidPrep.js KINDS). */
export const KIND_ORDER = ["flask", "food", "elixirs", "weapon", "potions", "other"];

/** At most this many alternatives in a line; the rest only as "+n weitere" (as the bot). */
export const MAX_ALTERNATIVES = 3;

const isEn = () => getLang() === "en";

/** A text of the server's tables in the menu language, the other one when it is empty. */
export function textOf(pair: DeEn | null | undefined): string {
    if (!pair) return "";
    return isEn() ? pair.en || pair.de : pair.de || pair.en;
}

/** An enchant's name in the menu language. */
export function enchantLabel(ref: GearCheckEnchantRef): string {
    return isEn() ? ref.labelEn || ref.label : ref.label || ref.labelEn;
}

/** The armory's enchant text without its leading "Enchant Chest:" / "Verzaubern: ". */
export function armoryText(text: string | undefined): string {
    return String(text || "").replace(/^[^\s:]+:\s*/, "").trim();
}

/** "HEAD" -> "Kopf" / "Head"; an unknown slot as it came. */
export function slotLabel(slot: string): string {
    return SLOT_LABELS[slot] || slot;
}

/** Position of a slot in the character sheet; unknown slots last. */
export function slotRank(slot: string): number {
    const i = SLOT_ORDER.indexOf(slot);
    return i < 0 ? SLOT_ORDER.length : i;
}

/** Position of a kind in the reading order; unknown kinds last. */
export function kindRank(kind: string): number {
    const i = KIND_ORDER.indexOf(kind);
    return i < 0 ? KIND_ORDER.length : i;
}

/** The slots where something could be better: a missing or a weak enchant. */
export function todoSlots(items: GearCheckEnchant[]): GearCheckEnchant[] {
    return items.filter((i) => i.status === "missing" || i.status === "weak");
}

/** The slots that already fit, in character-sheet order. */
export function fittingSlots(items: GearCheckEnchant[]): GearCheckEnchant[] {
    return items.filter((i) => i.status === "best" || i.status === "ok").sort((a, b) => slotRank(a.slot) - slotRank(b.slot));
}

export type EnchantTone = "bad" | "warn" | "good";

/**
 * The colour of a slot's enchant: a missing one red, a weak one amber - and so
 * is a missing one on a slot that weighs little (`extra`, e.g. an arcanum), no
 * alarm; a fitting one in the game's enchant green (as the setup's raider panel).
 */
export function enchantTone(i: Pick<GearCheckEnchant, "status" | "extra">): EnchantTone {
    if (i.status === "missing") return i.extra ? "warn" : "bad";
    return i.status === "weak" ? "warn" : "good";
}

/** What is on the item: the table's name in the menu language, else the armory's words; "" when nothing. */
export function wornLabel(i: Pick<GearCheckEnchant, "worn" | "name">): string {
    return i.worn ? enchantLabel(i.worn) : armoryText(i.name);
}

/**
 * The one line of the closed "Gearcheck" fold - calm, never a count of what is
 * "wrong": "Alle Verzauberungen passen", "Bei 2 Plätzen geht mehr", or why there
 * is nothing to judge (no spec, the armory).
 */
export function gearSummary(check: GearCheck): string {
    if (!check.supported) return t("profile.gearCheck.unsupported");
    if (!check.spec) return t("profile.gearCheck.sumNoSpec");
    const state = check.sheet?.state || "not_configured";
    if (state !== "found") return t(`profile.gearCheck.sumSheet.${state}`);
    if (!check.enchants) return t("profile.gearCheck.sumNothing");
    const todo = todoSlots(check.enchants.items).length;
    return todo ? t("profile.gearCheck.sumTodo", { count: todo }) : t("profile.gearCheck.sumAllFit");
}

/** The one line of the closed "Raidvorbereitung" fold: the first choice of flask and food, else what it is about. */
export function prepSummary(check: GearCheck): string {
    const prep = check.prep;
    if (!prep) return t("profile.gearCheck.prepIdle");
    if (!prep.hasSpecList) return t("profile.gearCheck.sumNoList", { spec: specLabel(check) });
    const firsts = (["flask", "food"] as const)
        .map((kind) => prep.groups.find((g) => g.kind === kind)?.best[0])
        .filter((i): i is PrepItem => !!i)
        .map(textOf);
    return firsts.length ? firsts.join(" · ") : t("profile.gearCheck.prepIdle");
}

/** The alternatives shown in a line and the ones only the "+n weitere" tooltip names. */
export function splitAlternatives<T>(ok: T[]): { shown: T[]; rest: T[] } {
    return { shown: ok.slice(0, MAX_ALTERNATIVES), rest: ok.slice(MAX_ALTERNATIVES) };
}

/** The spec's name in the menu language ("Kampf" / "Combat"), the key when the character does not list it. */
export function specLabel(check: GearCheck, key = check.spec): string {
    const spec = check.character.specs.find((s) => s.key === key);
    if (!spec) return key;
    return isEn() ? spec.labelEn || spec.label : spec.label || spec.labelEn;
}

const kindLabel = (kind: string) => t(`profile.gearCheck.kind.${kind}`);
const names = (items: PrepItem[]) => items.map(textOf).filter(Boolean);

/**
 * One choice of a line as the tables draw it: the name in the menu language and the WoW icon ("" when none);
 * `itemId` for a consumable (an item, linked to Wowhead for its tooltip) - an enchant has none.
 */
export interface Choice { name: string; icon: string; itemId?: number }

export const itemChoice = (i: PrepItem): Choice => ({ name: textOf(i), icon: i.icon || "", itemId: i.id || undefined });
export const enchantChoice = (e: GearCheckEnchantRef): Choice => ({ name: enchantLabel(e), icon: e.icon || "" });

/**
 * "**Fläschchen**: a (oder: b, c, d, +2 weitere)" - one group in plain text: the best choice with its name, the
 * alternatives in brackets (in Discord's card they are icons; the copied text has none, so it names them).
 */
function groupLine(g: PrepGroup): string {
    const [first, ...others] = names([...g.best, ...g.ok]);
    const head = `**${kindLabel(g.kind)}**: ${first || ""}`;
    if (!others.length) return head;
    const { shown, rest } = splitAlternatives(others);
    const list = [...shown, ...(rest.length ? [t("profile.gearCheck.more", { count: rest.length })] : [])].join(", ");
    return `${head} ${t("profile.gearCheck.copy.orList", { list })}`;
}

/**
 * The raid preparation as a Discord message (the lines of the bot's /gearcheck):
 * a heading, one line per group, then what the next raid wants on top with its
 * note small below. Without a list for the spec only the raid's items; without
 * a raid the general list. "" when there is nothing to copy.
 */
export function raidPrepText(check: GearCheck): string {
    const prep = check.prep;
    if (!prep) return "";
    const raid = prep.raid && prep.raid.items.length ? prep.raid : null;
    const raidItems = raid ? names(raid.items).join(" · ") : "";
    const note = raid && raid.note ? [`-# ${textOf(raid.note)}`] : [];
    if (!prep.hasSpecList) {
        const out = [t("profile.gearCheck.copy.noList", { spec: specLabel(check) })];
        if (raid) out.push(t("profile.gearCheck.copy.raidStill", { raid: textOf(raid.name) }), raidItems, ...note);
        return out.join("\n");
    }
    const head = check.nextRaid
        ? `**${t("profile.gearCheck.copy.takeAlong")}**`
        : t("profile.gearCheck.copy.general", { spec: specLabel(check) });
    const lines = [head, ...prep.groups.map(groupLine)];
    if (raid) lines.push(`**${t("profile.gearCheck.copy.forRaid", { raid: textOf(raid.name) })}** ${raidItems}`, ...note);
    return lines.join("\n");
}
