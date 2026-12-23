// The Addon-Inbox's "Zugeordnet" tab: uploads that were filed under a raid. Later
// uploads of the same evening keep flowing in there by themselves; a wrong pick is
// taken back here ("Zuordnung ändern"), which puts the loot back into the inbox.
import { useState } from "react";
import { Link } from "react-router-dom";
import { reassignLootInbox, type ApiError, type InboxLinkedSession } from "../../api";
import { useConfirm } from "../../components/ui/overlay/Modal";
import { Button } from "../../components/ui/Button";
import { RefreshIcon } from "../../components/ui/icons/icons";
import { sessionSpan } from "./inboxSession";
import { useT } from "../../i18n";

type Done = (msg: string, error?: boolean) => void;

function LinkedRow({ link, onDone, onReopened }: { link: InboxLinkedSession; onDone: Done; onReopened: () => void }) {
    const t = useT();
    const ask = useConfirm();
    const [busy, setBusy] = useState(false);
    const raid = link.eventLabel || link.eventId || "—";
    const upload = link.contentLabel || t("history.inboxCard.raidFallback");

    const reassign = async () => {
        const text = t("history.linked.changeText", { event: raid, count: link.itemCount + link.appended });
        if (!(await ask({ title: t("history.linked.changeTitle"), text, action: t("history.linked.change") }))) return;
        setBusy(true);
        try {
            const r = await reassignLootInbox(link.sessionId);
            if (!r.id) onDone(t("history.linked.onlyLink", { event: raid }));
            else {
                onDone([
                    t("history.linked.changed", { count: r.moved }),
                    r.missing ? t("history.linked.missing", { count: r.missing, event: raid }) : "",
                ].filter(Boolean).join(" "));
                onReopened();
            }
        } catch (err) {
            onDone((err as ApiError).message, true);
        }
        setBusy(false);
    };

    return (
        <div className="hl-wait-row hl-linked-row">
            <span className="hl-wait-when mono">{sessionSpan({ startedAt: link.startedAt, endedAt: 0 })}</span>
            <span className="hl-wait-what">
                <b>{upload}</b>
                <small>{[
                    t("history.waiting.items", { count: link.itemCount }),
                    link.appended > 0 ? t("history.inboxCard.appended", { count: link.appended }) : "",
                    link.reporter ? t("history.waiting.from", { name: link.reporter }) : "",
                ].filter(Boolean).join(" · ")}</small>
            </span>
            <span className="hl-wait-what">
                {link.eventId
                    ? <Link className="mlink" to={`/history/event?event=${encodeURIComponent(link.eventId)}`}>{raid}</Link>
                    : <b>{raid}</b>}
                <small>{t("history.linked.raid")}</small>
            </span>
            <Button variant="ghost" size="sm" icon={<RefreshIcon />} disabled={busy} onClick={reassign}
                aria-label={t("history.linked.changeAria", { upload, event: raid })}>{t("history.linked.change")}</Button>
        </div>
    );
}

export function LinkedList({ linked, onDone, onReopened }: { linked: InboxLinkedSession[]; onDone: Done; onReopened: () => void }) {
    const t = useT();
    if (!linked.length) return <div className="empty hl-wait-empty">{t("history.linked.empty")}</div>;
    return (
        <div className="hl-wait-list">
            <div className="hl-wait hl-wait-flat">
                {linked.map((l) => <LinkedRow key={l.sessionId} link={l} onDone={onDone} onReopened={onReopened} />)}
            </div>
            <p className="hl-wait-foot">{t("history.linked.foot")}</p>
        </div>
    );
}
