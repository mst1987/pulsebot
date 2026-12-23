// The Addon-Inbox's building blocks: one card per raid session the WoW addon's
// uploader sent in, waiting for someone to say which raid it belongs to.
// The page around them is pages/history/HistoryInboxPage.tsx.
//
// The upload already did the guessing — it matched the session's own start time
// against the Raid-Helper events of that day — so the common case is one glance
// and one click on "Übernehmen". The event only has to be touched when the match
// is ambiguous (two raids the same day: every candidate is shown, nothing is
// preselected so nobody confirms a coin flip by reflex) or wrong.
//
// Accepting is remembered on the server: the rest of the raid night arrives in
// the same event by itself, without anyone coming back here. Dismissing is
// remembered too, so a session thrown away does not reappear on the next upload.
import { useState } from "react";
import {
    acceptLootInbox, dismissLootInbox,
    type ApiError, type Category, type HistoryEvent, type InboxMatchEvent, type InboxSession,
} from "../../api";
import { formatEventTime, formatTime as hhmm } from "../../lib/format";
import { useToast } from "../../components/shell/Jobs";
import { useConfirm } from "../../components/ui/overlay/Modal";
import { Button, IconButton } from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import Expand from "../../components/ui/layout/Expand";
import IconTile from "../../components/ui/icons/IconTile";
import WowIcon from "../../components/ui/icons/WowIcon";
import { InfoIcon, TrashIcon } from "../../components/ui/icons/icons";
import { ItemIcon, contentIcon } from "../../components/loot/LootBadges";
import { shortDay } from "./ItemAwardsDialog";
import { InboxLootModal, OtherEventFields, type OtherEvent } from "./InboxParts";
import { dominantContent, sessionSpan } from "./inboxSession";
import { tParts, useT } from "../../i18n";

// How many item icons the card shows before "+n".
const ICONS_SHOWN = 6;

/** A Raid-Helper event as a radio card. */
function EventRadio({ ev, checked, onPick, aside }: {
    ev: InboxMatchEvent;
    checked: boolean;
    onPick: () => void;
    aside?: React.ReactNode;
}) {
    const t = useT();
    return (
        <button type="button" role="radio" aria-checked={checked} className={`hl-radio${checked ? " on" : ""}`} onClick={onPick}>
            <span className="dot" aria-hidden="true" />
            <IconTile icon="raids" tone={checked ? undefined : "none"} />
            <span className="txt">
                <b>{ev.eventLabel}</b>
                <small>{[ev.startTime ? formatEventTime(ev.startTime) : "", ev.categoryName].filter(Boolean).join(" · ")}</small>
                {!!ev.total && (
                    <span
                        className="muted" data-tip={t("history.waiting.participantsTip")}
                        data-tip-sub={ev.matchedNames?.length ? ev.matchedNames.join(", ") : undefined}
                    >{t("history.waiting.participants", { matched: ev.matched || 0, count: ev.total })}</span>
                )}
            </span>
            {aside}
        </button>
    );
}

export function InboxSessionCard({ session, events, categories, onDone }: {
    session: InboxSession;
    events: HistoryEvent[];
    categories: Category[];
    onDone: (msg: string) => void;
}) {
    const t = useT();
    const ask = useConfirm();
    const toast = useToast();
    const match = session.match;
    // A raid of another instance is no candidate; it stays reachable under "Anderes Event".
    const candidates = (match?.candidates?.length
        ? match.candidates
        : (match?.suggested ? [match.suggested] : [])).filter((c) => c.fits !== "no");
    // Preselect the suggestion; an ambiguous day deliberately preselects nothing.
    const [pick, setPick] = useState<OtherEvent>({
        eventId: match?.ambiguous ? "" : (match?.suggested?.eventId || ""), manualLabel: "", categoryId: "",
    });
    const { eventId, manualLabel, categoryId } = pick;
    const [busy, setBusy] = useState<"" | "accept" | "dismiss">("");
    // "Anderes Event" — the full event list and the no-event path, folded away
    // while a candidate card answers the question.
    const [otherOpen, setOtherOpen] = useState(!candidates.length);
    const [lootOpen, setLootOpen] = useState(false);

    const contentId = dominantContent(session.items);
    const title = session.contentLabel || session.instance || t("history.shared.unknownRaid");

    const accept = async () => {
        setBusy("accept");
        try {
            const r = await acceptLootInbox({ id: session.id, event: eventId, manualLabel, categoryId });
            onDone(r.skipped
                ? t("history.inboxCard.acceptedSkipped", { count: r.added, event: r.eventLabel, skipped: r.skipped })
                : t("history.inboxCard.accepted", { count: r.added, event: r.eventLabel }));
        } catch (err) {
            toast((err as ApiError).message, "err");
            setBusy("");
        }
    };

    const dismiss = async () => {
        if (!(await ask({ title: t("history.inboxCard.dismissTitle"), text: t("history.inboxCard.dismissText", { title, span: sessionSpan(session), count: session.itemCount }), action: t("common.discard") }))) return;
        setBusy("dismiss");
        try {
            await dismissLootInbox(session.id);
            onDone(t("history.inboxCard.dismissed"));
        } catch (err) {
            toast((err as ApiError).message, "err");
            setBusy("");
        }
    };

    const status = !match
        ? <Badge tone="mid" tip={t("history.inboxCard.notLoaded")} tipSub={t("history.inboxCard.notLoadedSub")}>{t("history.inboxCard.notLoaded")}</Badge>
        : match.ambiguous && candidates.length > 1
            ? <Badge tone="bad" tip={t("history.inboxCard.multiTip")} tipSub={t("history.inboxCard.multiSub")}>{t("history.inboxCard.multi", { count: candidates.length })}</Badge>
            : match.suggested
                ? <Badge tone="ok">{t("history.inboxCard.unique")}</Badge>
                : <Badge tone="mid">{t("history.shared.noEvent")}</Badge>;

    const reporter = session.reporter || t("history.inboxCard.unknownReporter");
    const uploadInfo = [
        session.realm ? t("history.inboxCard.fromRealm", { name: reporter, realm: session.realm }) : t("history.inboxCard.from", { name: reporter }),
        session.tokenName ? t("history.inboxCard.token", { name: session.tokenName }) : "",
        session.addonVersion ? t("history.inboxCard.addon", { version: session.addonVersion }) : "",
        session.updatedAt ? t("history.shared.last", { date: `${shortDay(session.updatedAt)} ${hhmm(session.updatedAt)}` }) : "",
    ].filter(Boolean).join(" · ");

    const shown = session.items.slice(0, ICONS_SHOWN);
    const disabledReason = !eventId ? t("history.inboxCard.chooseFirst") : "";

    return (
        <div className="dash-card hl-card hl-session">
            <div className="hl-session-head">
                <WowIcon name={contentIcon(contentId)} size={36} className="raid-ico" />
                <div className="hl-session-title">
                    <b>{title}</b>
                    <div>
                        {session.startedAt > 0 && <Badge>{sessionSpan(session)}</Badge>}
                        <Badge count>{tParts("history.shared.items", { count: session.itemCount })}</Badge>
                        {/* Visible that the raid name was derived, not reported by
                            the addon — otherwise it reads like a fact nobody
                            questions any more. */}
                        {session.contentSource === "items" && (
                            <Badge tone="accent" tip={t("history.inboxCard.detectedTip")} tipSub={t("history.inboxCard.detectedSub", { matched: session.contentMatched, count: session.itemCount })}>{t("history.inboxCard.detected")}</Badge>
                        )}
                    </div>
                </div>
                {status}
                <IconButton icon={<InfoIcon />} size="sm" tip={t("history.inboxCard.upload")} tipSub={uploadInfo} />
            </div>

            <div className="hl-session-body">
                <div>
                    <span className="hl-lbl">{match?.ambiguous ? t("history.inboxCard.chooseEvent") : t("history.inboxCard.event")}</span>
                    {candidates.length > 0 && (
                        <div className={candidates.length > 1 ? "hl-radio-grid" : "hl-radio-list"} role="radiogroup" aria-label={t("history.inboxCard.event")}>
                            {candidates.map((c) => (
                                <EventRadio key={c.eventId} ev={c} checked={eventId === c.eventId} onPick={() => setPick({ ...pick, eventId: c.eventId })} />
                            ))}
                        </div>
                    )}
                    <div className={candidates.length ? "hl-inbox-gap" : undefined}>
                        {candidates.length > 0 && (
                            <Expand open={otherOpen} onToggle={() => setOtherOpen((v) => !v)} label={t("history.inboxCard.other")} />
                        )}
                        {otherOpen && (
                            <div className={`hl-inbox-other${candidates.length ? " hl-inbox-gap" : ""}`}>
                                <OtherEventFields
                                    session={session} events={events} categories={categories} withAuto
                                    value={pick} onChange={setPick} exclude={candidates.map((c) => c.eventId)}
                                />
                            </div>
                        )}
                    </div>
                </div>
                <div>
                    <span className="hl-lbl">{t("history.inboxCard.loot")}</span>
                    <div className="hl-icons">
                        {shown.map((it, i) => (
                            <span key={`${it.itemId}-${i}`} data-tip={it.itemName || t("history.shared.itemFallback", { id: it.itemId })} data-tip-sub={it.character}>
                                <ItemIcon url={it.itemIconUrl} quality={it.itemQuality} size="md" />
                            </span>
                        ))}
                        {session.itemCount > shown.length && <Badge count>+{session.itemCount - shown.length}</Badge>}
                    </div>
                </div>
            </div>

            <div className="hl-session-foot">
                <Button variant="go" icon="loot" onClick={accept} disabled={!!busy || !eventId} running={busy === "accept"}>{t("common.apply")}</Button>
                <Button variant="ghost" onClick={() => setLootOpen(true)}>{t("history.shared.viewLoot")}</Button>
                {disabledReason && <span className="muted">{disabledReason}</span>}
                <IconButton
                    className="danger-end" icon={<TrashIcon />} tone="danger"
                    tip={t("history.inboxCard.dismissTip")} tipSub={t("history.inboxCard.dismissSub")}
                    disabled={!!busy} onClick={dismiss}
                />
            </div>

            <InboxLootModal session={session} title={title} open={lootOpen} onClose={() => setLootOpen(false)} />
        </div>
    );
}
