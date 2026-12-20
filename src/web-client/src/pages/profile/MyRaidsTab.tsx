// "Mein Profil" > "Meine Raids" (design canvas "Meine Raids", variant C
// "Agenda"; server side src/web/signups/profileRaids.js on services/signups/myRaids.js, the
// list of the bot's /meineraids): the raider's own raids on every server of
// the network, in the version the menu shows.
//
//   stage     the next raid: when, where, which character, setup place, own
//             bosses in the published raid plan, softres list
//             - with the raid picture (the one Discord shows) as a wide banner
//   agenda    the raids after it, one line each - day, picture, raid, character,
//             and the setup place as one big word coloured by its meaning
//   side      "Braucht deine Antwort": raids without an answer that still take
//             one, and the ones answered with "Vielleicht"
//   past      behind the switch "Vergangene Raids" (off by default)
//   filter    the chips "Alle / Angemeldet / Im Setup" (kept in localStorage) narrow
//             stage, agenda and past by the server's flags of each row; the side
//             "Braucht deine Antwort" always shows every raid that takes an answer
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { getMyRaids, type MyRaid, type MyRaidCharacter } from "../../api";
import { useApi } from "../../hooks/useApi";
import { usePersistedState } from "../../lib/ui/persistedState";
import { RaidLoader, Segment, Switch } from "../../components/ui";
import { buttonClass } from "../../components/ui/Button";
import WowIcon from "../../components/ui/icons/WowIcon";
import PugBadge from "../../components/signup/PugBadge";
import { classColorProps } from "../../components/character/ClassSpec";
import { specLabel } from "../../lib/wow/wowNames";
import { formatDayMonth, formatTime, formatWeekday, formatWith, relativeDayLabel } from "../../lib/format";
import { planHref, signupHref, usePlanMine } from "../dashboard/personalRaid";
import { useT } from "../../i18n";
import { asFilter, canAnswer, filterRaids, placeWord, raidHint, stateOf, type MyRaidsFilter, type T, type Tone } from "./myRaidsState";

const STATUS_TONE: Record<string, Tone> = { tentative: "tentative", late: "late", bench: "bench", signed: "muted", absence: "bad" };

function specOf(c: MyRaidCharacter): string {
    return c.specKey ? specLabel(c.specKey, c.spec) : c.spec;
}

/** What follows one character's name: its spec, its own answer, or - with several - its own setup place. */
function charNote(raid: MyRaid, c: MyRaidCharacter, several: boolean, t: T): { text: string; tone: Tone } {
    const place = c.places.find((p) => !p.bench) || c.places[0];
    if (several && place) {
        const { word, tone } = placeWord(place, t);
        const hint = raidHint(raid, place, t);
        // a no-break space before the dot: a line never starts with the separator
        return { text: hint ? `${word}\u00a0\u00b7 ${hint}` : word, tone };
    }
    const status = c.status || raid.status;
    if (status && status !== "signed" && status !== "absence") return { text: t(`dashboard.personal.status.${status}`), tone: STATUS_TONE[status] || "muted" };
    // signed, but the approved setup left them out: the answer says more than the spec
    if (several && c.setupState === "notPlaced") return { text: t("dashboard.personal.setup.notPlaced"), tone: "medium" };
    if (status === "signed" && (several || c.setupState === "notPlaced")) return { text: t("dashboard.personal.status.signed"), tone: "muted" };
    return { text: specOf(c), tone: "muted" };
}

/** One character: spec icon, name in the class colour, then its note. */
function CharName({ c, note }: { c: MyRaidCharacter; note?: { text: string; tone: Tone } }) {
    return (
        <span className="pf-mr-char">
            {c.specIcon && <WowIcon name={c.specIcon} size={16} />}
            <span {...classColorProps(c.classColor)}>{c.character}</span>
            {note && note.text && <span className={`pf-mr-${note.tone}`}>{note.text}</span>}
        </span>
    );
}

function Chars({ raid }: { raid: MyRaid }) {
    const t = useT();
    const chars = raid.characters;
    const several = chars.length > 1;
    const quiet = raid.cancelled || raid.status === "absence";
    return (
        <>
            {chars.map((c, i) => (
                <span key={`${c.character}-${i}`} className="pf-mr-sep-item">
                    <CharName c={c} note={quiet ? undefined : charNote(raid, c, several, t)} />
                </span>
            ))}
        </>
    );
}

/** "Server › Kategorie" */
function whereOf(raid: MyRaid): string {
    return [raid.serverName, raid.categoryName].filter(Boolean).join(" \u203a ");
}

/** "Morgen, Fr., 18.12. um 19:45" */
function stageWhen(raid: MyRaid, t: T): string {
    const ms = raid.startTime * 1000;
    const rel = relativeDayLabel(raid.startTime);
    return t("profile.myRaids.when", {
        day: rel ? rel.charAt(0).toUpperCase() + rel.slice(1) : "",
        date: `${formatWith(ms, { weekday: "short" })}, ${formatDayMonth(ms)}`,
        time: formatTime(ms),
    });
}

function Field({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="pf-mr-field">
            <span className="pf-mr-label">{label}</span>
            <span className="pf-mr-value">{children}</span>
        </div>
    );
}

/** The own bosses of the published plan, each opening that boss; nothing without a plan. */
function PlanField({ token }: { token: string }) {
    const t = useT();
    const mine = usePlanMine(token);
    if (mine.state === "none") return null;
    return (
        <Field label={t("profile.myRaids.stage.plan")}>
            {mine.state === "loading" && <span className="pf-mr-muted">{t("dashboard.personal.plan.loading")}</span>}
            {mine.state === "error" && <a href={planHref(token)}>{t("dashboard.personal.plan.open")}</a>}
            {mine.state === "done" && (mine.bosses.length
                ? mine.bosses.map((b) => <span key={b.key} className="pf-mr-sep-item"><a href={planHref(token, b.key)}>{b.label}</a></span>)
                : <a href={planHref(token)}>{t("dashboard.personal.plan.none")}</a>)}
        </Field>
    );
}

/** "Raidplan: 6 Bosse" - the published plan, its bosses in the tooltip (server side, no load per raid). */
function PlanLink({ raid }: { raid: MyRaid }) {
    const t = useT();
    const count = raid.planBosses.length;
    return (
        <a href={planHref(raid.planToken)} data-tip={count ? t("dashboard.personal.plan.title") : undefined} data-tip-sub={count ? raid.planBosses.join("\n") : undefined}>
            {count ? t("profile.myRaids.planBosses", { count }) : t("dashboard.personal.plan.title")}
        </a>
    );
}

/**
 * The raid picture Discord shows, or "" - also once it failed to load (a zone Blizzard has no art for): then the
 * raid's icon stands where the picture would.
 */
function usePicture(raid: MyRaid): { src: string; onError: () => void } {
    const [failed, setFailed] = useState("");
    const src = raid.image && raid.image !== failed ? raid.image : "";
    return { src, onError: () => setFailed(raid.image || "") };
}

/** The agenda's picture: a fixed 16:9 box with the raid picture, or the raid's icon in the same box. */
function Thumb({ raid }: { raid: MyRaid }) {
    const pic = usePicture(raid);
    return (
        <span className="pf-mr-thumb">
            {pic.src
                ? <img src={pic.src} alt={raid.imageName || raid.title} loading="lazy" decoding="async" onError={pic.onError} />
                : <WowIcon name={raid.icon || "raids"} size={32} />}
        </span>
    );
}

/** The next raid, large: with a picture a wide banner carrying when, where and the title; without one the icon. */
function Stage({ raid }: { raid: MyRaid }) {
    const t = useT();
    const state = stateOf(raid, t);
    const where = whereOf(raid);
    const pic = usePicture(raid);
    const text = (
        <div className="pf-mr-stage-text">
            <span className="pf-mr-stage-line">
                <span className="pf-mr-sep-item">{stageWhen(raid, t)}</span>
                {/* the badge wraps together with the place, never alone onto a line */}
                {(where || raid.openToAll) && <span className="pf-mr-sep-item">{where}<PugBadge open={raid.openToAll} /></span>}
            </span>
            <Link className="pf-mr-stage-title" to={signupHref(raid.id)}>{raid.title}</Link>
        </div>
    );
    return (
        <section className={`pf-mr-stage${raid.cancelled ? " pf-mr-cancelled" : ""}`} aria-label={t("profile.myRaids.stage.label")}>
            {pic.src
                ? (
                    <div className="pf-mr-banner">
                        <img src={pic.src} alt={raid.imageName || raid.title} loading="lazy" decoding="async" onError={pic.onError} />
                        {text}
                    </div>
                )
                : (
                    <div className="pf-mr-stage-top">
                        <WowIcon name={raid.icon || "raids"} size={56} />
                        {text}
                    </div>
                )}
            <div className="pf-mr-fields">
                <Field label={t("profile.myRaids.stage.playing")}>
                    {raid.status
                        ? <Chars raid={raid} />
                        : <span className="pf-mr-muted">{t("profile.myRaids.notSignedUp")}</span>}
                </Field>
                <Field label={t("profile.myRaids.stage.setup")}>
                    <span className={`pf-mr-strong pf-mr-${state.tone}`}>{state.word}</span>
                    {state.hint && <span className="pf-mr-muted"> {state.hint}</span>}
                </Field>
                {raid.planToken && <PlanField token={raid.planToken} />}
                {raid.softresUrl && (
                    <Field label={t("profile.myRaids.stage.softres")}>
                        <a href={raid.softresUrl} target="_blank" rel="noreferrer">{t("dashboard.personal.softres.ready")}</a>
                    </Field>
                )}
                {canAnswer(raid) && <Link className={buttonClass("go", "sm")} to={signupHref(raid.id)}>{t("dashboard.personal.signUp")}</Link>}
            </div>
        </section>
    );
}

/** One raid of the agenda: day, raid with character, setup place. */
function Row({ raid, past = false }: { raid: MyRaid; past?: boolean }) {
    const t = useT();
    const ms = raid.startTime * 1000;
    const state = stateOf(raid, t);
    const where = whereOf(raid);
    return (
        <li className={`pf-mr-row${raid.cancelled ? " pf-mr-cancelled" : ""}`}>
            <span className="pf-mr-day">
                <span className="pf-mr-wd">{formatWeekday(ms)}</span>
                <span className="pf-mr-dt">{`${formatDayMonth(ms)} ${formatTime(ms)}`}</span>
            </span>
            <Thumb raid={raid} />
            <span className="pf-mr-mid">
                <span className="pf-mr-title-line">
                    {past
                        ? <span className="pf-mr-title">{raid.title}</span>
                        : <Link className="pf-mr-title" to={signupHref(raid.id)}>{raid.title}</Link>}
                    {(where || raid.openToAll) && (
                        // the badge wraps together with the place, never alone onto a line
                        <span className="pf-mr-where">
                            {where}
                            <PugBadge open={raid.openToAll} />
                        </span>
                    )}
                </span>
                <span className="pf-mr-chars">
                    {raid.status
                        ? <Chars raid={raid} />
                        : <span className="pf-mr-muted">{t("profile.myRaids.notSignedUp")}</span>}
                    {raid.planToken && !raid.cancelled && <span className="pf-mr-sep-item"><PlanLink raid={raid} /></span>}
                </span>
            </span>
            <span className={`pf-mr-state pf-mr-${state.tone}`}>
                {state.word}
                {state.hint && <span className="pf-mr-hint">{state.hint}</span>}
            </span>
        </li>
    );
}

/** "Braucht deine Antwort": open raids without an answer, and the "Vielleicht" ones. */
function NeedsAnswer({ raids }: { raids: MyRaid[] }) {
    const t = useT();
    const open = raids.filter((r) => canAnswer(r) || (r.status === "tentative" && !r.cancelled));
    return (
        <aside className="pf-mr-side" aria-label={t("profile.myRaids.side.title")}>
            <h3>{t("profile.myRaids.side.title")}</h3>
            {open.length === 0 && <p className="pf-mr-muted pf-mr-side-row">{t("profile.myRaids.side.none")}</p>}
            {open.map((r) => {
                const ms = r.startTime * 1000;
                const deadline = r.deadline && !r.deadlinePassed
                    ? t("profile.myRaids.side.deadline", { when: `${formatWeekday(r.deadline * 1000)} ${formatTime(r.deadline * 1000)}` })
                    : "";
                return (
                    <div key={r.id} className="pf-mr-side-row">
                        <span className="pf-mr-side-t">{`${r.title}, ${formatWith(ms, { weekday: "short" })}, ${formatDayMonth(ms)}`}</span>
                        {r.status === "tentative"
                            ? (
                                <>
                                    <span className="pf-mr-muted">{t("profile.myRaids.side.tentative")}</span>
                                    <Link to={signupHref(r.id)}>{t("profile.myRaids.side.change")}</Link>
                                </>
                            )
                            : (
                                <>
                                    {deadline && <span className="pf-mr-muted">{deadline}</span>}
                                    <Link className={buttonClass("go", "sm")} to={signupHref(r.id)}>{t("dashboard.personal.signUp")}</Link>
                                </>
                            )}
                    </div>
                );
            })}
            <Link className="pf-mr-all" to="/signups">{t("profile.myRaids.side.all")}</Link>
        </aside>
    );
}

/** "Keine Raids, in denen du im Setup stehst. Alle zeigen" - a filter that left nothing, with the way back. */
function FilterEmpty({ filter, onReset, className }: { filter: MyRaidsFilter; onReset: () => void; className: string }) {
    const t = useT();
    return (
        <p className={className}>
            {t(filter === "inSetup" ? "profile.myRaids.filter.emptyInSetup" : "profile.myRaids.filter.emptySignedUp")}{" "}
            <button type="button" className="pf-mr-reset" onClick={onReset}>{t("profile.myRaids.filter.showAll")}</button>
        </p>
    );
}

export default function MyRaidsTab({ version }: { version: string }) {
    const t = useT();
    const [past, setPast] = useState(false);
    const [storedFilter, setFilter] = usePersistedState<string>("profile-myraids-filter", "all");
    const filter = asFilter(storedFilter);
    const resetFilter = () => setFilter("all");
    // the coming raids load once per version; the switch asks the past ones on their own, so
    // turning it on or off never reloads (or blanks) what is already on screen
    const state = useApi(() => getMyRaids(version), [version]);
    const pastState = useApi(() => getMyRaids(version, true, false), [version], { enabled: past });
    const data = state.data;
    const pastAll = pastState.data?.past;
    const pastRaids = pastAll && filterRaids(pastAll, filter);
    const shown = data ? filterRaids(data.raids, filter) : [];
    // the servers of the shown raids, like the count: a filter can leave raids of one server only
    const servers = new Set(shown.map((r) => r.guildId).filter(Boolean)).size;
    const head = (
        <div className="pf-mr-head">
            <span className="pf-mr-count">
                {data ? t("profile.myRaids.count", { count: shown.length }) : ""}
                {servers > 1 ? ` ${t("profile.myRaids.servers", { count: servers })}` : ""}
            </span>
            <span className="pf-mr-tools">
                <Segment<MyRaidsFilter>
                    ariaLabel={t("profile.myRaids.filter.label")}
                    size="sm"
                    value={filter}
                    onChange={setFilter}
                    options={[
                        { value: "all", label: t("profile.myRaids.filter.all") },
                        { value: "signedUp", label: t("profile.myRaids.filter.signedUp"), tip: t("profile.myRaids.filter.signedUpTip") },
                        { value: "inSetup", label: t("profile.myRaids.filter.inSetup"), tip: t("profile.myRaids.filter.inSetupTip") },
                    ]}
                />
                <Switch checked={past} onChange={setPast} label={t("profile.myRaids.pastSwitch")} tip={t("profile.myRaids.pastTip")} />
            </span>
        </div>
    );
    if (!data) {
        return (
            <div className="pf-mr">
                {head}
                {state.error
                    ? <p className="pf-mr-muted">{t("profile.myRaids.failed")}</p>
                    : <RaidLoader compact text={t("profile.myRaids.loading")} />}
            </div>
        );
    }
    const [next, ...rest] = shown;
    return (
        <div className="pf-mr">
            {head}
            {state.error && <p className="pf-mr-muted">{t("profile.myRaids.failed")}</p>}
            {data.raids.length > 0
                ? (
                    <div className="pf-mr-layout">
                        {next
                            ? <Stage raid={next} />
                            : <FilterEmpty filter={filter} onReset={resetFilter} className="pf-mr-empty pf-mr-filter-empty" />}
                        {/* never filtered: what still takes an answer is the point of it */}
                        <NeedsAnswer raids={data.raids} />
                        {rest.length > 0 && <ul className="pf-mr-agenda">{rest.map((r) => <Row key={`${r.guildId}-${r.id}`} raid={r} />)}</ul>}
                    </div>
                )
                : (
                    <p className="pf-mr-empty">
                        {t("profile.myRaids.empty")} <Link to="/signups">{t("profile.myRaids.side.all")}</Link>
                    </p>
                )}
            {past && (
                <section className="pf-mr-past" aria-label={t("profile.myRaids.pastTitle")}>
                    <h3>{t("profile.myRaids.pastTitle")}</h3>
                    {!pastRaids
                        ? (pastState.error
                            ? <p className="pf-mr-muted">{t("profile.myRaids.failed")}</p>
                            : <RaidLoader compact text={t("profile.myRaids.loading")} />)
                        : pastRaids.length
                            ? <ul className="pf-mr-agenda">{pastRaids.map((r) => <Row key={`${r.guildId}-${r.id}`} raid={r} past />)}</ul>
                            : pastAll?.length
                                ? <FilterEmpty filter={filter} onReset={resetFilter} className="pf-mr-muted" />
                                : <p className="pf-mr-muted">{t("profile.myRaids.pastEmpty")}</p>}
                </section>
            )}
        </div>
    );
}
