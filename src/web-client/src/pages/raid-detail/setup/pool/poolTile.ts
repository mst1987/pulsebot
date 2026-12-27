// What a tile in "Angemeldet" says and where it stands (PoolPanel.tsx): a raider
// who can simply be placed is a plain tile with icon and name; somebody whose ID
// is used up, who cancelled their place or who has a shadowban gets a coloured tile in a section of its own
// at the end of the column. A hint only - every tile can still be placed.
import type { SetupPerson } from "../../../../api";
import type { NoteLevel, VermerkNotesMap, VermerkShort, VermerkShortMap } from "../../../../api/roster/vermerke";
import { reasonSummary } from "../../../../components/vermerke/markText";
import { t } from "../../../../i18n";
import { dateTime, markedStatus, raidIdWhere, statusLabel, statusRank, type MarkedStatus } from "../setupText";

/** Why somebody is not simply free: their ID is used up, they cancelled their place, or a shadowban (which wins - it counts for every raid). */
export type PoolBlock = "raidId" | "declined" | "shadowban";
/** The sections of a column: plain signups, the signup states, then who is blocked. */
export type PoolSection = "" | MarkedStatus | PoolBlock;

/** `line`: a line of its own under the others (what is written in the note). */
export type PoolPart = { key: string; text: string; className?: string; tip?: string; level?: NoteLevel; line?: boolean };

const noteOf = (p: SetupPerson, vermerke: VermerkShortMap | undefined): VermerkShort | undefined => vermerke?.[p.userId] || undefined;

export function poolBlock(p: SetupPerson, vermerke?: VermerkShortMap): PoolBlock | "" {
    if (noteOf(p, vermerke)?.level === "shadowban") return "shadowban";
    if (p.declinedAt) return "declined";
    return p.raidIdTaken ? "raidId" : "";
}

export const poolSection = (p: SetupPerson, vermerke?: VermerkShortMap): PoolSection => poolBlock(p, vermerke) || markedStatus(p.status);

export const isBlock = (s: PoolSection): s is PoolBlock => s === "raidId" || s === "declined" || s === "shadowban";

const BLOCK_RANK: Record<PoolBlock, number> = { raidId: 8, declined: 9, shadowban: 10 };

/** Free first, then late, tentative, reserve, then the used ID, who cancelled, the shadowban last; a warning or hint at the end of its section. */
export function poolRank(p: SetupPerson, vermerke?: VermerkShortMap): number {
    const block = poolBlock(p, vermerke);
    const section = block ? BLOCK_RANK[block] : statusRank(p.status);
    const level = noteOf(p, vermerke)?.level;
    return section * 10 + (block === "shadowban" ? 0 : level === "warning" ? 2 : level === "hint" ? 1 : 0);
}

/** The word of a section ("ID vergeben", "Abgesagt", "Shadowban", "Vielleicht"). */
export function sectionWord(s: PoolSection): string {
    if (s === "raidId") return t("setup.poolPanel.idTaken");
    if (s === "declined") return t("setup.slot.declined");
    if (s === "shadowban") return t("vermerke.level.shadowban");
    return s ? statusLabel(s) : "";
}

/**
 * The second line of a tile, the reason for its place first. What the section's
 * head says already ("Shadowban", "ID vergeben") is not repeated.
 * `note`: "2. Char von …" of a further character. `notes`: the notes with their
 * text (area "vermerke" only) - the weightiest one that says something, last.
 */
export function poolParts(p: SetupPerson, vermerke?: VermerkShortMap, note?: { text: string; tip?: string }, extraRoles: string[] = [], notes?: VermerkNotesMap): PoolPart[] {
    const block = poolBlock(p, vermerke);
    const short = noteOf(p, vermerke);
    const out: PoolPart[] = [];
    if (short?.level) {
        const reasons = reasonSummary(t, short.reasons || {});
        const word = t(`vermerke.level.${short.level}`);
        const text = block === "shadowban" ? reasons || word : [word, reasons].filter(Boolean).join(" · ");
        out.push({ key: "note", level: short.level, text, className: `se-pp-why-${short.level}` });
    }
    if (p.raidIdTaken) {
        const id: PoolPart = { key: "id", text: block === "raidId" ? raidIdWhere(p.raidIdTaken) : t("setup.poolPanel.idTaken"), className: "se-pp-why-id" };
        if (block === "raidId") out.unshift(id);
        else out.push(id);
    }
    if (p.declinedAt) {
        // the section's head says that they cancelled, the line when
        const own = block === "declined";
        const part: PoolPart = { key: "declined", text: own ? dateTime(p.declinedAt) : t("setup.slot.declined"), className: "se-pp-why-declined" };
        if (own) out.unshift(part);
        else out.push(part);
    }
    // in a section of its own the signup's state is said here, else by the section
    const status = markedStatus(p.status);
    if (block && status) out.push({ key: "status", text: statusLabel(status), className: `se-pp-why-status se-sigv-${status}` });
    if (note) out.push({ key: "alt", text: note.text, tip: note.tip, className: "se-pp-why-alt" });
    for (const r of extraRoles) out.push({ key: `extra-${r}`, text: t(`setup.extra.short.${r}`), className: "se-pp-why-extra" });
    const said = short && notes?.[p.userId]?.find((n) => n.text);
    if (said) out.push({ key: "text", text: said.text, className: "se-pp-why-text", line: true });
    return out;
}
