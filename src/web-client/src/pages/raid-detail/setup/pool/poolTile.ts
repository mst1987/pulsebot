// What a tile in "Angemeldet" says and where it stands (PoolPanel.tsx): a raider
// who can simply be placed is a plain tile with icon and name; somebody whose ID
// is used up or who has a shadowban gets a coloured tile in a section of its own
// at the end of the column. A hint only - every tile can still be placed.
import type { SetupPerson } from "../../../../api";
import type { NoteLevel, VermerkShort, VermerkShortMap } from "../../../../api/roster/vermerke";
import { reasonSummary } from "../../../../components/vermerke/markText";
import { t } from "../../../../i18n";
import { markedStatus, raidIdConflict, raidIdHomeText, raidIdWhere, statusLabel, statusRank, type MarkedStatus } from "../setupText";

/** Why somebody is not simply free: their ID is used up, or a shadowban (which wins - it counts for every raid). */
export type PoolBlock = "raidId" | "shadowban";
/** The sections of a column: plain signups, the signup states, then who is blocked. */
export type PoolSection = "" | MarkedStatus | PoolBlock;

export type PoolPart = { key: string; text: string; className?: string; tip?: string; level?: NoteLevel };

const noteOf = (p: SetupPerson, vermerke: VermerkShortMap | undefined): VermerkShort | undefined => vermerke?.[p.userId] || undefined;

export function poolBlock(p: SetupPerson, vermerke?: VermerkShortMap): PoolBlock | "" {
    if (noteOf(p, vermerke)?.level === "shadowban") return "shadowban";
    return raidIdConflict(p) ? "raidId" : "";
}

export const poolSection = (p: SetupPerson, vermerke?: VermerkShortMap): PoolSection => poolBlock(p, vermerke) || markedStatus(p.status);

export const isBlock = (s: PoolSection): s is PoolBlock => s === "raidId" || s === "shadowban";

/** Free first, then late, tentative, reserve, then the used ID, the shadowban last; a warning or hint at the end of its section. */
export function poolRank(p: SetupPerson, vermerke?: VermerkShortMap): number {
    const block = poolBlock(p, vermerke);
    const section = block ? (block === "raidId" ? 8 : 9) : statusRank(p.status);
    const level = noteOf(p, vermerke)?.level;
    return section * 10 + (block === "shadowban" ? 0 : level === "warning" ? 2 : level === "hint" ? 1 : 0);
}

/** The word of a section ("ID vergeben", "Shadowban", "Vielleicht"). */
export function sectionWord(s: PoolSection): string {
    if (s === "raidId") return t("setup.poolPanel.idTaken");
    if (s === "shadowban") return t("vermerke.level.shadowban");
    return s ? statusLabel(s) : "";
}

/**
 * The second line of a tile, the reason for its place first. What the section's
 * head says already ("Shadowban", "ID vergeben") is not repeated.
 * `note`: "2. Char von …" of a further character.
 */
export function poolParts(p: SetupPerson, vermerke?: VermerkShortMap, note?: { text: string; tip?: string }, extraRoles: string[] = []): PoolPart[] {
    const block = poolBlock(p, vermerke);
    const short = noteOf(p, vermerke);
    const out: PoolPart[] = [];
    if (short?.level) {
        const reasons = reasonSummary(t, short.reasons || {});
        const word = t(`vermerke.level.${short.level}`);
        const text = block === "shadowban" ? reasons || word : [word, reasons].filter(Boolean).join(" · ");
        out.push({ key: "note", level: short.level, text, className: `se-pp-why-${short.level}` });
    }
    const taken = raidIdConflict(p);
    if (taken) {
        const id: PoolPart = { key: "id", text: block === "raidId" ? raidIdWhere(taken) : t("setup.poolPanel.idTaken"), className: "se-pp-why-id" };
        if (block === "raidId") out.unshift(id);
        else out.push(id);
    }
    // ID continuation: stood in the raid this event continues - a good sign, the tile stays plain
    if (p.raidIdHome) out.push({ key: "home", text: t("setup.raidId.home", { title: p.raidIdHome.title || "?" }), tip: raidIdHomeText(p.raidIdHome), className: "se-pp-why-home" });
    // in a section of its own the signup's state is said here, else by the section
    const status = markedStatus(p.status);
    if (block && status) out.push({ key: "status", text: statusLabel(status), className: `se-pp-why-status se-sigv-${status}` });
    if (note) out.push({ key: "alt", text: note.text, tip: note.tip, className: "se-pp-why-alt" });
    for (const r of extraRoles) out.push({ key: `extra-${r}`, text: t(`setup.extra.short.${r}`), className: "se-pp-why-extra" });
    return out;
}
