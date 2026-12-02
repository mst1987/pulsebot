import { useState } from "react";
import Chip from "../../components/ui/Chip";
import { usePersistedState } from "../../lib/ui/persistedState";
import {
    deleteAvailability, getAvailability, getRaiderAttendance,
    type ApiError, type AttendanceCategory, type AvailabilityEntry, type AvailabilityKind, type SignupStatus,
} from "../../api";
import { useApi } from "../../hooks/useApi";
import { useContentVersion } from "../../hooks/useContentVersion";
import { Badge, BackButton, Button, IconButton, WowIcon, useConfirm, type Tone } from "../../components/ui";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import { AbsenceIcon, CheckIcon, CheckMark, EditIcon, PlusIcon, TrashIcon } from "../../components/ui/icons/icons";
import { useToast } from "../../components/shell/Jobs";
import AvailabilityDialog from "../../components/signup/AvailabilityDialog";
import { categoryIcon, entryDays, entryState, entryWording, nightsInOrder, plainCategoryName } from "../../lib/roster/absences";
import { countsAsPresent, countsForQuota, statusLabel, statusOf, verdictTip } from "../../lib/roster/attendanceStatus";
import AttendanceCell from "../../components/roster/AttendanceCell";
import { categoryNames, entryCharacters, filterLabel, periodLabel, reachLabel } from "../../lib/signups/availability";
import { formatDayDate, formatTime } from "../../lib/format";
import { useT } from "../../i18n";

// "Meine Anwesenheit": a raider's own view of the Abwesenheiten page — their
// absence entries (enter, delete), and per raid category the quota as one big
// number, the counted raids as dots and a short list, and the coming raids with
// their own status. The orga opens the same view for one raider from the
// drawer (`userId`), with a way back. Built by GET /api/availability/attendance
// (src/web/availability/raiderAttendance.js).

const STATUS_TONE: Record<SignupStatus, Tone | undefined> = { signed: "ok", late: "mid", tentative: "mid", bench: undefined, absence: "bad" };

export default function MyAttendance({ userId = "", onBack }: {
    /** "" = the caller's own; else a raider the orga looks at. */
    userId?: string;
    onBack?: () => void;
}) {
    const t = useT();
    // counted within the menu's content version (#740): a switch loads it again
    const { version } = useContentVersion();
    const attendance = useApi(() => getRaiderAttendance(userId, version), [userId, version]);
    // the entries of whoever is shown; the caller's own data feeds the dialog when that is somebody else
    const entries = useApi(() => getAvailability(userId), [userId]);
    const caller = useApi(() => getAvailability(), [], { enabled: !!userId });
    // the dialog: a new entry (entryId "") or one to edit
    const [dialog, setDialog] = useState<{ kind: AvailabilityKind; entryId: string } | null>(null);
    // one category or all of them; remembered, and ignored once that category is no longer offered
    const [picked, setPicked] = usePersistedState("absences-mine-category", "");

    const data = attendance.data;
    if (attendance.error && !data) return <p className="ab-empty">{t("absences.loadError", { message: attendance.error.message })}</p>;
    if (!data) return <RaidLoader text={t("absences.mine.loading")} />;

    const other = !!userId && !data.own;
    const name = data.name || data.character || userId;
    const own = other ? caller.data : entries.data;
    const pick = data.categories.some((c) => c.id === picked) ? picked : "";
    const shown = pick ? data.categories.filter((c) => c.id === pick) : data.categories;
    // the icon of each category, for the entries that name one
    const known = Object.fromEntries(data.categories.map((c) => [c.id, { icon: c.icon || "", name: c.name }]));

    return (
        <div className="ab-mine">
            {onBack && (
                <div className="ab-mine-back">
                    <BackButton label={t("absences.mine.back")} onClick={onBack} />
                    {other && <h2>{t("absences.mine.of", { name })}</h2>}
                </div>
            )}

            <div className="ab-mine-grid">
            <section className="ab-own" aria-label={other ? t("absences.mine.entriesOf", { name }) : t("absences.mine.entries")}>
                <div className="ab-own-head">
                    <h3>{other ? t("absences.mine.entriesOf", { name }) : t("absences.mine.entries")}</h3>
                    {own && (
                        // neutral (ghost, no meaning colour): absence and attendance alike, the kind is picked in the dialog
                        <Button variant="ghost" size="sm" icon={<PlusIcon />} onClick={() => setDialog({ kind: "absence", entryId: "" })} data-tip={t("absences.enterTip")}>
                            {other ? t("absences.drawer.enterFor", { name }) : t("absences.enter")}
                        </Button>
                    )}
                </div>
                {entries.data && (
                    <EntryList
                        entries={entries.data.entries} today={entries.data.today} known={known}
                        names={{ ...Object.fromEntries(data.categories.map((c) => [c.id, c.name])), ...categoryNames(entries.data.servers) }}
                        onEdit={(e) => setDialog({ kind: e.kind, entryId: e.id })}
                        onRemoved={() => { void entries.reload(); }}
                    />
                )}
            </section>

            <div className="ab-mine-main">
            {data.categories.length > 1 && (
                <div className="chip-row ab-att-filter" role="group" aria-label={t("absences.mine.filterAria")}>
                    <Chip pressed={!pick} tone={!pick ? "accent" : undefined} icon={!pick ? <CheckMark /> : undefined} onClick={() => setPicked("")}>
                        {t("absences.mine.allCategories")}
                    </Chip>
                    {data.categories.map((c) => (
                        <Chip key={c.id} pressed={pick === c.id} tone={pick === c.id ? "accent" : undefined} icon={<WowIcon name={categoryIcon(c.icon)} size={16} />} onClick={() => setPicked(c.id)}>
                            {plainCategoryName(c.name || c.id)}
                        </Chip>
                    ))}
                </div>
            )}

            {data.categories.length ? (
                <div className="ab-atts">
                    {shown.map((c) => (
                        <CategoryCard
                            key={c.id} cat={c} userId={data.userId} name={name} canEdit={!!data.canEdit}
                            onSaved={() => { void attendance.reload(); }}
                        />
                    ))}
                </div>
            ) : <p className="ab-empty">{other ? t("absences.mine.noCategoriesOf", { name }) : t("absences.mine.noCategories")}</p>}
            </div>
            </div>

            {own && (
                <AvailabilityDialog
                    key={dialog ? `${dialog.kind}:${dialog.entryId}` : "closed"}
                    kind={dialog ? dialog.kind : null}
                    entryId={dialog ? dialog.entryId : ""}
                    own={own}
                    target={other ? { userId, name, character: "", className: "" } : null}
                    categoryId={pick}
                    onClose={() => setDialog(null)}
                    onSaved={() => { void entries.reload(); void attendance.reload(); }}
                />
            )}
        </div>
    );
}

function EntryList({ entries, today, known, names, onEdit, onRemoved }: {
    entries: AvailabilityEntry[]; today: string; known: Record<string, { icon: string; name: string }>; names: Record<string, string>;
    onEdit: (entry: AvailabilityEntry) => void; onRemoved: () => void;
}) {
    const t = useT();
    const shown = entries.filter((e) => entryState(e, today) !== "past");
    if (!shown.length) return <p className="ab-note">{t("absences.mine.noEntries")}</p>;
    return (
        <ul className="ab-entries">
            {shown.map((e) => <OwnEntry key={e.id} entry={e} today={today} category={known[e.categoryId]} names={names} onEdit={() => onEdit(e)} onRemoved={onRemoved} />)}
        </ul>
    );
}

function OwnEntry({ entry, today, category, names, onEdit, onRemoved }: {
    entry: AvailabilityEntry; today: string; category?: { icon: string; name: string }; names: Record<string, string>; onEdit: () => void; onRemoved: () => void;
}) {
    const t = useT();
    const ask = useConfirm();
    const toast = useToast();
    const state = entryState(entry, today);
    // an entry with servers says where it holds in its own line; an older one names its category in the heading
    const scoped = !!(entry.scope && entry.scope.length);
    // an older entry names its category in the wording: only what it is limited to is left
    const reach = scoped ? reachLabel(entry, names) : filterLabel(entry);
    const wording = entryWording({ kind: entry.kind, categoryName: scoped ? "" : entry.categoryName || (category && category.name) || "" });
    const chars = entry.kind === "presence" ? entryCharacters(entry) : [];
    const remove = async () => {
        if (!(await ask({ title: t("absences.drawer.removeTitle"), text: t("absences.drawer.removeText", { period: periodLabel(entry.from, entry.to) }), action: t("common.delete") }))) return;
        try {
            await deleteAvailability(entry.id);
            toast(t("absences.drawer.removed"));
            onRemoved();
        } catch (e) {
            toast((e as ApiError).message, "err");
        }
    };
    return (
        <li className={`ab-entry is-${entry.kind}`}>
            <span className="ab-entry-ico" aria-hidden="true">{wording.icon === "present" ? <CheckIcon /> : <AbsenceIcon />}</span>
            <div className="ab-entry-main">
                <div className="ab-entry-type">
                    <b>{t(wording.key)}</b>
                    {wording.category && <CategoryLabel icon={category && category.icon} name={wording.category} />}
                    <Badge size="sm" tone={state === "running" ? "mid" : "accent"}>{t(`absences.state.${state}`)}</Badge>
                </div>
                <div className="ab-entry-period">
                    <span>{periodLabel(entry.from, entry.to)}</span>
                    <span className="ab-entry-days">{t("absences.days", { count: entryDays(entry) })}</span>
                </div>
                {reach && <div className="ab-entry-sub ab-entry-scope"><span>{reach}</span></div>}
                {chars.length > 0 && <div className="ab-entry-sub ab-entry-chars">{chars.map((c) => <span key={c}>{c}</span>)}</div>}
                {(entry.comment || entry.byOrga) && (
                    <div className="ab-entry-sub">
                        {entry.comment && <span>{t("common.quoted", { text: entry.comment })}</span>}
                        {entry.byOrga && <span>{t("absences.drawer.byOrga")}</span>}
                    </div>
                )}
            </div>
            <div className="ab-entry-acts">
                <IconButton size="sm" icon={<EditIcon />} tip={t("signups.availability.edit")} onClick={onEdit} />
                <IconButton size="sm" tone="danger" icon={<TrashIcon />} tip={t("absences.drawer.remove")} onClick={() => void remove()} />
            </div>
        </li>
    );
}

/** One category: the quota, every counted night as a status field (#677; the orga may correct one) and as a list, the coming raids. */
function CategoryCard({ cat, userId, name, canEdit, onSaved }: { cat: AttendanceCategory; userId: string; name: string; canEdit: boolean; onSaved: () => void }) {
    const t = useT();
    const nights = nightsInOrder(cat.raids);
    return (
        <section className="ab-att" aria-label={cat.name || cat.id}>
            <div className="ab-att-head">
                <WowIcon name={categoryIcon(cat.icon)} size={24} />
                <h3>{plainCategoryName(cat.name || cat.id)}</h3>
                {cat.link === "auto" && <Badge size="sm" tip={t("absences.mine.autoTip")}>{t("absences.mine.auto")}</Badge>}
            </div>
            {cat.pct === null || !cat.total ? (
                <p className="ab-note">{t("absences.mine.noRaids")}</p>
            ) : (
                <>
                    <div className="ab-att-figure">
                        <b>{t("absences.mine.pct", { pct: cat.pct })}</b>
                        <span>{t("absences.mine.ofRaids", { attended: cat.attended, count: cat.total })}</span>
                        <span className="ab-att-window">{t("absences.mine.window", { count: cat.window })}</span>
                    </div>
                    <div className="ab-hist" role="list" aria-label={t("absences.mine.nightsAria")}>
                        {nights.map((r) => (
                            <span key={r.eventId} role="listitem" className="ab-hist-cell">
                                <AttendanceCell night={r} userId={userId} name={name} canEdit={canEdit} onSaved={onSaved} />
                            </span>
                        ))}
                    </div>
                    <ul className="ab-att-list">
                        {[...nights].reverse().map((r) => (
                            <li key={r.eventId} className={countsAsPresent(statusOf(r)) ? "ab-att-in" : countsForQuota(statusOf(r)) ? "ab-att-out" : "ab-att-neutral"} data-att={statusOf(r)}>
                                <span className="ab-att-date">{formatDayDate(r.startTime * 1000)}</span>
                                <span className="ab-att-title">{r.title}</span>
                                <span className="ab-att-verdict tipped" tabIndex={0} data-tip={statusLabel(statusOf(r))} data-tip-sub={verdictTip(r)}>
                                    {statusLabel(statusOf(r))}
                                </span>
                            </li>
                        ))}
                    </ul>
                </>
            )}
            {cat.upcoming.length > 0 && (
                <div className="ab-att-next">
                    <h4>{t("absences.mine.next")}</h4>
                    <ul className="ab-att-list">
                        {cat.upcoming.map((u) => (
                            <li key={u.eventId}>
                                <span className="ab-att-date">{`${formatDayDate(u.startTime * 1000)} ${formatTime(u.startTime * 1000)}`}</span>
                                <span className="ab-att-title">{u.title}</span>
                                <StatusPill status={u.status} url={u.url} />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </section>
    );
}

/** A category as the entries name it: its raid icon (a neutral one when unknown) and the plain name. */
function CategoryLabel({ icon, name }: { icon?: string; name: string }) {
    return (
        <span className="ab-cat">
            <WowIcon name={categoryIcon(icon)} size={16} />
            <span>{plainCategoryName(name)}</span>
        </span>
    );
}

function StatusPill({ status, url }: { status: SignupStatus | ""; url: string }) {
    const t = useT();
    const badge = <Badge size="sm" tone={status ? STATUS_TONE[status] : undefined}>{t(`absences.mine.status.${status || "none"}`)}</Badge>;
    if (!url) return badge;
    return <a className="ab-att-pill" href={url} target="_blank" rel="noreferrer">{badge}</a>;
}
