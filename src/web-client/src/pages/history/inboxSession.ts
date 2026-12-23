// How an uploaded raid session is named on the Addon-Inbox's cards: its time span and its raid.
import type { LootItem } from "../../api";
import { formatTime as hhmm } from "../../lib/format";
import { shortDay } from "./ItemAwardsDialog";

/** "Do 11.09. · 20:02–23:18"; just the start when the session has no end. */
export function sessionSpan(s: { startedAt: number; endedAt: number }): string {
    if (!s.startedAt) return "";
    const start = `${shortDay(s.startedAt)} · ${hhmm(s.startedAt)}`;
    return s.endedAt > s.startedAt && hhmm(s.endedAt) !== hhmm(s.startedAt) ? `${start}–${hhmm(s.endedAt)}` : start;
}

/** The raid most of the session's items come from — its icon heads the card. */
export function dominantContent(items: LootItem[]): string {
    const counts = new Map<string, number>();
    for (const it of items) if (it.contentId) counts.set(it.contentId, (counts.get(it.contentId) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}
