// What the raider panel (RaiderPanel.tsx) says in words, worked out of what it
// knows: the one thing to look at first, the enchants, who else brings a buff and
// the message about the enchants. Pure, in the active language.
import type { SetupBuff, SetupConfirmation, SetupPerson, StoredSetup } from "../../../../api";
import type { EnchantItem, EnchantLabel, GearEnchants, SetupGear } from "../../../../api/events/setupGear";
import type { VermerkShort } from "../../../../api/roster/vermerke";
import { getLang, t } from "../../../../i18n";
import { isOpenNotInLog, type OpenFields } from "../../../../lib/roster/attendanceStatus";
import { SLOT_LABELS } from "../../../../lib/roster/rosterView";
import { qualityName } from "../../../../lib/wow/itemQuality";
import { classLabel } from "../../../../lib/wow/wowNames";
import { markedStatus, raidIdConflict, raidIdText, statusLabel } from "../setupText";

export type Tone = "bad" | "warn" | "good" | "";
export type Point = { key: string; text: string; tone: Tone };

/** An enchant's label in the page's language; `short` = only what it gives, "Geringes Arkanum (Stärke +8)" -> "Stärke +8". */
export function enchantText(e: EnchantLabel, short = false): string {
    const label = getLang() === "en" ? e.labelEn : e.label;
    const inner = short ? /\(([^()]*[a-zäöü][^()]*)\)$/i.exec(label) : null;
    return inner ? inner[1] : label;
}

/** What is on the item: the table's words in the page's language, else the armory's without its "Enchanted: ". */
export function wornText(item: Pick<EnchantItem, "name" | "worn">, short = false): string {
    return item.worn ? enchantText(item.worn, short) : armoryText(item.name);
}

/** "Enchanted: +8 Agility" -> "+8 Agility". */
export const armoryText = (text: string) => text.replace(/^[^\s:]+:\s*/, "");

/** A missing enchant is red, a weak one amber - and so is a missing arcanum (head, legs: `extra`), that is no alarm. */
export function enchantTone(i: Pick<EnchantItem, "status" | "extra"> | undefined): Tone {
    if (i?.status === "missing") return i.extra ? "warn" : "bad";
    return i?.status === "weak" ? "warn" : "";
}

/** "2 Enchants fehlen · 1 schwach", "Alle 10 Enchants passen"; "" without a check. */
export function enchantLine(e: GearEnchants | null | undefined): string {
    if (!e) return "";
    if (!e.missing && !e.weak) return t("setup.panel.enchantsFine", { count: e.good });
    return [
        e.missing ? t("setup.panel.enchantsMissing", { count: e.missing }) : "",
        e.weak ? t("setup.panel.enchantsWeak", { count: e.weak }) : "",
    ].filter(Boolean).join(" · ");
}

/** The class the armory knows the character as, where it is not the raider's. */
export function otherClassOf(gear: SetupGear | null, p: SetupPerson): string {
    const name = gear?.state === "found" ? gear.summary?.className || "" : "";
    return name && name.toLowerCase() !== (p.classId || "").toLowerCase() ? classLabel(name, name) : "";
}

/**
 * What a raid lead has to know about the raider, the most important first - always
 * in this order: signed off, raid ID used, a warning or shadowban, not in the armory
 * or another class there, "Vielleicht" / "Spät", nights not in the log still to decide (only for whoever may
 * decide them: `history.canEdit`), the enchants. Empty = nothing to settle.
 */
export function pointsOf(p: SetupPerson, { confirmation, vermerk, gear, history }: { confirmation?: SetupConfirmation; vermerk?: VermerkShort; gear: SetupGear | null; history?: { canEdit?: boolean; nights: OpenFields[] } | null }): Point[] {
    const out: Point[] = [];
    if (confirmation === "declined") out.push({ key: "declined", text: t("setup.slot.declined"), tone: "bad" });
    // ID continuation (raidIdHome): their ID belongs here - nothing to settle, so no point
    const raidId = raidIdText(raidIdConflict(p));
    if (raidId) out.push({ key: "raidId", text: raidId, tone: "bad" });
    if (vermerk?.level === "shadowban" || vermerk?.level === "warning") out.push({ key: "vermerk", text: t(`vermerke.level.${vermerk.level}`), tone: "bad" });
    if (gear?.state === "not_found") out.push({ key: "armory", text: t("setup.panel.notInArmory"), tone: "warn" });
    const other = otherClassOf(gear, p);
    if (other) out.push({ key: "class", text: t("setup.gear.otherClass", { cls: other }), tone: "warn" });
    if (markedStatus(p.status)) out.push({ key: "status", text: t("setup.panel.signedAs", { status: statusLabel(p.status) }), tone: "warn" });
    const openNights = history?.canEdit ? history.nights.filter(isOpenNotInLog).length : 0;
    if (openNights) out.push({ key: "openNights", text: t("attendance.open.count", { count: openNights }), tone: "warn" });
    const e = gear?.state === "found" ? gear.enchants : null;
    if (e && (e.missing || e.weak)) {
        const bad = e.items.some((i) => enchantTone(i) === "bad");
        out.push({ key: "enchants", text: enchantLine(e), tone: bad ? "bad" : "warn" });
    }
    return out;
}

const QUALITIES = ["LEGENDARY", "EPIC", "RARE", "UNCOMMON", "COMMON", "POOR"];

/** "3 episch", "13 selten", "1 ungewöhnlich" - the worn items by quality. */
export function qualityCounts(gear: SetupGear): { quality: string; text: string }[] {
    const counts = new Map<string, number>();
    for (const g of gear.gear) {
        if (g.slot === "SHIRT" || g.slot === "TABARD") continue;
        const q = qualityName(g.quality);
        counts.set(q, (counts.get(q) || 0) + 1);
    }
    return QUALITIES.filter((q) => counts.get(q)).map((quality) => ({ quality, text: t(`setup.panel.quality.${quality}`, { count: counts.get(quality) || 0 }) }));
}

/** How many others in the groups bring the same buff. */
export function othersWith(setup: StoredSetup, userId: string, buff: SetupBuff): number {
    return setup.groups.flatMap((g) => g.slots).filter((s) => s.userId !== userId && (s.brings || []).some((b) => b.key === buff.key)).length;
}

/** What to do about the enchants, one line per item; `worn` = what it replaces, "" where nothing is on the item. */
export function enchantTodos(e: GearEnchants | null | undefined): { slot: string; tone: Tone; better: string; worn: string }[] {
    return (e?.items || []).filter((i) => i.status === "missing" || i.status === "weak").map((i) => {
        const better = i.better.map((b) => enchantText(b)).join(t("setup.panel.or"));
        return { slot: i.slot, tone: enchantTone(i), better, worn: i.status === "weak" ? wornText(i) : "" };
    });
}

/** The message a raid lead copies for the raider. */
export function enchantMessage(p: SetupPerson, e: GearEnchants, raid: string): string {
    return [
        t("setup.panel.message", { name: p.character, raid }),
        ...enchantTodos(e).map((d) => `${SLOT_LABELS[d.slot] || d.slot}: ${d.better}${d.worn && ` ${t("setup.panel.instead")} ${d.worn}`}`),
    ].join("\n");
}
