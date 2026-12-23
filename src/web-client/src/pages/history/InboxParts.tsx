// What the Addon-Inbox's ready and waiting uploads share: when and where the raid
// was, its loot at a glance and in full, and picking a raid outside the candidates.
import type { Category, HistoryEvent, InboxSession, LootItem } from "../../api";
import { formatEventTime, formatTime as hhmm } from "../../lib/format";
import { itemQualityProps } from "../../lib/wow/itemQuality";
import { LootTable } from "../../components/loot/LootTable";
import { ItemIcon, RaiderChip, contentIcon } from "../../components/loot/LootBadges";
import { Modal } from "../../components/ui/overlay/Modal";
import { Button } from "../../components/ui/Button";
import { shortDay } from "./ItemAwardsDialog";
import { useT } from "../../i18n";
import { useVersionExamples } from "../../hooks/useVersionExamples";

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

/** The upload's loot in full, as the history will show it. */
export function InboxLootModal({ session, title, open, onClose }: { session: InboxSession; title: string; open: boolean; onClose: () => void }) {
    const t = useT();
    return (
        <Modal
            open={open}
            onClose={onClose}
            width={980}
            icon={contentIcon(dominantContent(session.items))}
            tone="history"
            kicker={sessionSpan(session)}
            title={t("history.inboxCard.modalTitle", { title, count: session.itemCount })}
            footer={<Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>}
        >
            <LootTable items={session.items} />
        </Modal>
    );
}

// How many items a waiting upload lists before "Alle ansehen".
const LOOT_SHOWN = 8;

/** Which export is this? Its loot by name with who got it, the rest behind a button. */
export function LootGlance({ items, onAll }: { items: LootItem[]; onAll: () => void }) {
    const t = useT();
    if (!items.length) return null;
    return (
        <div className="hl-wait-loot">
            <ul>
                {items.slice(0, LOOT_SHOWN).map((it, i) => (
                    <li key={`${it.itemId}-${i}`}>
                        <ItemIcon url={it.itemIconUrl} quality={it.itemQuality} />
                        <span {...itemQualityProps(it.itemQuality, "hl-wait-item")}>{it.itemName || t("history.shared.itemFallback", { id: it.itemId })}</span>
                        {it.character && <RaiderChip character={it.character} classColor={it.classColor} iconUrl={it.specIconUrl} />}
                    </li>
                ))}
            </ul>
            <Button variant="ghost" size="sm" onClick={onAll}>{t("history.waiting.allLoot", { count: items.length })}</Button>
        </div>
    );
}

/** What the "Anderes Event" fields hold. */
export type OtherEvent = { eventId: string; manualLabel: string; categoryId: string };

/** Any raid of the server, or a title of one's own when there was no event. */
export function OtherEventFields({ session, events, categories, value, onChange, exclude, withAuto = false }: {
    session: InboxSession;
    events: HistoryEvent[];
    categories: Category[];
    value: OtherEvent;
    onChange: (next: OtherEvent) => void;
    /** Raids that already stand above as candidates. */
    exclude: string[];
    /** Offer "match by date again" (uploads of an addon without a game version). */
    withAuto?: boolean;
}) {
    const t = useT();
    const examples = useVersionExamples();
    const { eventId, manualLabel, categoryId } = value;
    return (
        <>
            <select
                aria-label={t("history.inboxCard.otherAria")} value={exclude.includes(eventId) ? "" : eventId}
                onChange={(e) => onChange({ ...value, eventId: e.target.value })}
            >
                <option value="">{t("history.inboxCard.chooseOption")}</option>
                {events.filter((ev) => !exclude.includes(ev.id)).map((ev) => (
                    <option key={ev.id} value={ev.id}>
                        {ev.title || t("history.shared.untitled")}{ev.startTime ? ` · ${formatEventTime(ev.startTime)}` : ""}
                    </option>
                ))}
                {withAuto && <option value="__auto__">{t("history.inboxCard.auto")}</option>}
                <option value="__manual__">{t("history.inboxCard.manual")}</option>
            </select>
            {(eventId === "__manual__" || eventId === "__auto__") && (
                <div className="hl-manual">
                    <input
                        type="text" value={manualLabel} aria-label={t("history.shared.titleAria")}
                        // The recognised raid as placeholder: it is almost always the title one would type.
                        placeholder={session.contentLabel ? `${session.contentLabel} — ${shortDay(session.startedAt)}` : t("history.inboxCard.titlePlaceholder", { example: examples.short })}
                        onChange={(e) => onChange({ ...value, manualLabel: e.target.value })}
                    />
                    <select
                        aria-label={t("history.shared.category")} value={categoryId} onChange={(e) => onChange({ ...value, categoryId: e.target.value })}
                        data-tip={t("history.shared.category")} data-tip-sub={t("history.inboxCard.categorySub")}
                    >
                        <option value="">{t("history.shared.noCategory")}</option>
                        {categories.filter((c) => c.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>
            )}
        </>
    );
}
