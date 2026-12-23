// Who took part in a raid an upload could belong to, on the Addon-Inbox's candidate rows and radio cards.
//
// Two lines beside the raid: how many of the loot winners were in it, and how many people in all. Hover,
// focus or tap opens the names, grouped by what decides the assignment: winners who are NOT on the raid's
// list first, then the winners who are, then everybody else. The server picks the best source it has (an
// evaluated log, the setup, the signups) and the head line says which one it was.
import type { InboxAttendees, InboxMatchEvent } from "../../api";
import RichTip from "../ui/overlay/RichTip";
import { besidePlacement } from "../../lib/ui/popoverPosition";
import { RaiderChip } from "./LootBadges";
import { useT } from "../../i18n";

type Person = { name: string; classColor: string; specIconUrl: string };

function Group({ title, people, missing = false }: { title: string; people: Person[]; missing?: boolean }) {
    if (!people.length) return null;
    return (
        <div className={`hl-att-grp${missing ? " hl-att-missing" : ""}`}>
            <b>{title} <span>({people.length})</span></b>
            <ul>
                {people.map((p) => <li key={p.name}><RaiderChip character={p.name} classColor={p.classColor} iconUrl={p.specIconUrl} /></li>)}
            </ul>
        </div>
    );
}

function AttendeeList({ a, count }: { a: InboxAttendees; count: number }) {
    const t = useT();
    const others = a.people.filter((p) => !p.loot);
    return (
        <>
            <div className="hl-att-head">{t(`history.attendees.head.${a.source}`, { count })}</div>
            {a.source !== "log" && <div className="hl-att-note">{t("history.attendees.noLog")}</div>}
            <Group missing title={t("history.attendees.missing")} people={a.missing} />
            <Group title={t("history.attendees.loot")} people={a.people.filter((p) => p.loot)} />
            <Group title={t("history.attendees.others")} people={others.filter((p) => !p.reserve)} />
            <Group title={t("history.attendees.reserve")} people={others.filter((p) => p.reserve)} />
            {a.unnamed > 0 && <div className="hl-att-note">{t("history.attendees.unnamed", { count: a.unnamed })}</div>}
        </>
    );
}

/** "5 von 6 Loot-Empfängern angemeldet" and "23 Teilnehmer", the names on hover; the count alone when the list is unknown. */
export default function AttendeeCount({ ev }: { ev: InboxMatchEvent }) {
    const t = useT();
    const a = ev.attendees;
    if (!a) {
        if (!ev.total) return null;
        return (
            <span
                className="hl-wait-count" data-tip={t("history.waiting.participantsTip")}
                data-tip-sub={ev.matchedNames?.length ? ev.matchedNames.join(", ") : undefined}
            >{t("history.waiting.participants", { matched: ev.matched || 0, count: ev.total })}</span>
        );
    }
    const matched = a.people.filter((p) => p.loot).length;
    const total = matched + a.missing.length;
    // Somebody without a place counts when they got loot: they were there after all.
    const count = a.people.filter((p) => p.loot || !p.reserve).length + a.unnamed;
    const winners = total > 0
        ? t(a.source === "log" ? "history.attendees.winnersLog" : "history.waiting.participants", { matched, count: total })
        : "";
    const all = t("history.attendees.count", { count });
    return (
        <RichTip
            width={440} place={besidePlacement()} className="hl-att" anchorClass="rtip-anchor hl-wait-count hl-att-trigger" label={[winners, all].filter(Boolean).join(", ")}
            trigger={<>{winners && <span>{winners}</span>}<span className="hl-att-all">{all}</span></>}
        >
            <AttendeeList a={a} count={count} />
        </RichTip>
    );
}
