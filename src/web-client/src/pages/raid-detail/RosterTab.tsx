// Tab "Anmeldungen" (id "roster"): the raidplan and the attendance in one place,
// because both answer the same question — who is coming? No card head repeating
// the tab: one line with the state and the tab's actions, role and status counts
// as badges, raid groups 1–5 (an own event: role columns) and below them the two
// lists a raid lead acts on: who has not reacted, and who reacted but is not in the plan.
// Those lists and the tab's actions are the orga's (Oct 2026): drawn in an OrgaZone for
// the orga, left out for a raider — who sees the lineup, names, specs and roles only.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { AttendancePerson, EventSignupEntry, GameRole, SetupPlayer, SetupRole, SignupStatus } from "../../api";
import { wowIconUrl } from "../../lib/wow/wowIcon";
import { CAN_ALSO } from "../../lib/signups/status";
import { shownCharacterName } from "../../lib/signups/characterName";
import { Button, buttonClass } from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import IconTile from "../../components/ui/icons/IconTile";
import Expand from "../../components/ui/layout/Expand";
import WowIcon from "../../components/ui/icons/WowIcon";
import { classColorProps } from "../../components/character/ClassSpec";
import {
    ROLE_META, ROLE_ORDER, SIGNUP_META, SIGNUP_ORDER, byLabel, personLabel, personRef, slotRef,
    type RaidCtx,
} from "./meta";
import SpecTile from "./SpecTile";
import type { VermerkShortMap } from "../../api/roster/vermerke";
import VermerkMark from "../../components/vermerke/VermerkMark";
import { OrgaZone } from "../../components/ui/layout/OrgaZone";
import { t, useT } from "../../i18n";

const norm = (s: string) => s.trim().toLowerCase();

/** "4 Magier, 2 Hexenmeister" — the tooltip behind a role badge. */
function classSpread(players: SetupPlayer[]): string {
    const counts = new Map<string, number>();
    for (const p of players) {
        const label = p.specName || p.className || t("raidDetail.roster.unknown");
        counts.set(label, (counts.get(label) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${n} ${label}`).join(", ");
}

/** One person as a chip: spec tile + name, or the Discord name when no character is known. */
function PersonChip({ p, status, onOpen, vermerke, lastNames }: { p: AttendancePerson; status?: SignupStatus; onOpen: () => void; vermerke?: VermerkShortMap; lastNames?: boolean }) {
    const t = useT();
    const prof = p.profile;
    const discordName = p.displayName || p.id;
    const label = personLabel(p);
    const tipSub = [status ? SIGNUP_META[status].label : "", prof?.specName, p.character ? `@${discordName}` : ""].filter(Boolean).join(" · ");
    return (
        <button type="button" className="rd-chip" data-tip={label} data-tip-sub={tipSub || undefined} onClick={onOpen}>
            {prof ? <SpecTile iconUrl={prof.iconUrl} classColor={prof.classColor} size="sm" /> : null}
            <span {...classColorProps(prof?.classColor)}>{p.character ? shownCharacterName(label, lastNames) : `@${discordName}`}</span>
            {/* the note's mark (#981): the chip is a button, so the symbol and its tooltip only */}
            <VermerkMark short={vermerke?.[p.id]} userId={p.id} link={false} />
            {!p.character && <Badge>{t("raidDetail.roster.noCharacter")}</Badge>}
            {status && status !== "signed" && <Badge tone={SIGNUP_META[status].tone}>{SIGNUP_META[status].label}</Badge>}
        </button>
    );
}

const OWN_ROLES: GameRole[] = ["tank", "healer", "melee", "ranged"];

/**
 * One raider of the lineup: for the orga a button into the player dialog (their raids and loot),
 * for a raider a plain row — the dialog shows other people's history, so their names open nothing.
 */
function PlayerRow({ onOpen, tip, tipSub, children }: { onOpen?: () => void; tip: string; tipSub?: string; children: ReactNode }) {
    return onOpen
        ? <button type="button" className="rd-pl" data-tip={tip} data-tip-sub={tipSub} onClick={onOpen}>{children}</button>
        : <div className="rd-pl rd-pl-static" data-tip={tip} data-tip-sub={tipSub}>{children}</div>;
}

/**
 * An own event's signups (#256) in role columns — one compact line per raider:
 * spec tile, character, and two small marks when there is more to know. What
 * they "can also" do and their comment sit in the tooltip, never in the row.
 * The sign-offs are one badge with the names in its tooltip.
 */
function OwnSignupGroups({ signups, target, roleTargets, openPlayer, vermerke, lastNames }: {
    signups: EventSignupEntry[]; target?: number; roleTargets?: Partial<Record<GameRole, number>> | null; openPlayer: RaidCtx["openPlayer"];
    /** Vermerke (#981): only in the orga's answer past maySeeShort */
    vermerke?: VermerkShortMap;
    /** characters have a last name (WoW Forever): a long one is shortened on the line, the tooltip keeps it whole */
    lastNames?: boolean;
}) {
    const t = useT();
    const coming = signups.filter((s) => s.status !== "absence");
    const absent = signups.filter((s) => s.status === "absence");
    // Who is on the bench — the waiting list of a full raid (#306) among them.
    // Nobody moves up by itself; this is the line that says there is someone to move.
    const bench = signups.filter((s) => s.status === "bench");
    if (!signups.length) return <p className="rd-empty">{t("raidDetail.roster.ownEmpty")}</p>;
    // Design pilot C: one lead sentence instead of a badge row - how many come, then the doubts as words
    const nComing = coming.filter((s) => s.status !== "bench").length;
    const doubts = SIGNUP_ORDER.filter((st) => st !== "signed" && st !== "bench" && st !== "absence")
        .map((st) => ({ st, n: coming.filter((s) => s.status === st).length }))
        .filter((x) => x.n > 0)
        .map((x) => `${x.n} ${SIGNUP_META[x.st].label.toLowerCase()}`);
    return (
        <>
            <p className="rd-lead" aria-label={t("raidDetail.roster.leadAria")}>
                <b>{target ? t("raidDetail.roster.lead", { count: nComing, target }) : t("raidDetail.roster.leadNoTarget", { count: nComing })}</b>
                {doubts.map((d) => <span key={d} className="rd-lead-sub">{d}</span>)}
            </p>
            <div className="rd-groups rd-own">
                {OWN_ROLES.map((role) => {
                    const list = coming.filter((s) => s.role === role);
                    // the planned places of the role (its composition): "3 von 3", an open place in the accent
                    const want = roleTargets?.[role];
                    const signed = list.filter((s) => s.status !== "bench").length;
                    return (
                        <div className="rd-group" key={role}>
                            <div className="rd-group-head">
                                <span className="kicker">{ROLE_META[role].label}</span>
                                {want
                                    ? <span className={signed < want ? "rd-gh-n open" : "rd-gh-n"}>{t("raidDetail.roster.roleHeadOf", { count: signed, target: want })}</span>
                                    : <span className="rd-gh-n">{t("raidDetail.roster.roleHeadCount", { count: list.length })}</span>}
                            </div>
                            <div className="rd-plist">
                                {list.map((s) => {
                                    const also = s.canAlso.map((r) => CAN_ALSO[r].label).join(", ");
                                    const sub = [
                                        s.specLabel,
                                        s.status !== "signed" ? SIGNUP_META[s.status].label : "",
                                        s.name ? `@${s.name}` : "",
                                        also ? t("raidDetail.roster.canAlso", { roles: also }) : "",
                                        s.comment ? t("common.quoted", { text: s.comment }) : "",
                                    ].filter(Boolean).join(" · ");
                                    const color = classColorProps(s.classColor);
                                    return (
                                        <PlayerRow
                                            key={s.userId}
                                            tip={s.character || s.name || s.userId} tipSub={sub || undefined}
                                            onOpen={openPlayer && (() => openPlayer({
                                                name: s.character || s.name, discordName: s.name || undefined, classColor: s.classColor,
                                                className: s.className, specName: s.specLabel, iconUrl: wowIconUrl(s.specIcon, 36),
                                                role: s.role || undefined, status: s.status, signupUserId: s.userId,
                                            }))}
                                        >
                                            <SpecTile iconUrl={s.specIcon ? wowIconUrl(s.specIcon, 36) : undefined} classColor={s.classColor} />
                                            <span className="rd-pl-text">
                                                <span className="rd-pnameline">
                                                    <span className={`rd-pname ${color.className || ""}`} style={color.style}>{s.character ? shownCharacterName(s.character, lastNames) : s.name}</span>
                                                    <VermerkMark short={vermerke?.[s.userId]} userId={s.userId} link={false} />
                                                </span>
                                                <span className="rd-pspec">{s.specLabel}</span>
                                            </span>
                                            <span className="rd-own-marks">
                                                {s.canAlso.length > 0 && <span className="rd-own-mark" aria-label={t("raidDetail.roster.canAlso", { roles: also })}>+{s.canAlso.length}</span>}
                                                {s.comment && <span className="rd-own-mark" aria-label={t("raidDetail.roster.comment")}>…</span>}
                                            </span>
                                            {s.status !== "signed" && <span className={`rd-pstat rd-pstat-${s.status}`}>{SIGNUP_META[s.status].label}</span>}
                                        </PlayerRow>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>
            {(bench.length > 0 || absent.length > 0) && (
                <div className="rd-badges">
                    {bench.length > 0 && (
                        <Badge
                            tone="mid"
                            tip={t("raidDetail.roster.benchCount", { count: bench.length })}
                            tipSub={t("raidDetail.roster.benchSub", { names: bench.map((s) => s.character || s.name || s.userId).join(", ") })}
                        >
                            {t("raidDetail.roster.benchCount", { count: bench.length })}
                        </Badge>
                    )}
                    {absent.length > 0 && (
                        <Badge
                            tone="bad"
                            tip={t("raidDetail.roster.absentCount", { count: absent.length })}
                            tipSub={absent.map((s) => [s.character || s.name || s.userId, s.comment ? t("common.quoted", { text: s.comment }) : ""].filter(Boolean).join(" ")).join(", ")}
                        >
                            {t("raidDetail.roster.absentCount", { count: absent.length })}
                        </Badge>
                    )}
                </div>
            )}
        </>
    );
}

/** Whether anybody is expected to sign up: the category has a roster (#658) or raider roles. */
function expectsRaiders(data: RaidCtx["data"]): boolean {
    return data.attendanceSource ? true : data.attendanceSource === null ? false : !!data.attendanceRoleIds.length;
}

/**
 * Why the attendance check cannot run, at the head of the tab: a badge (a state,
 * never clickable) — and where it can be fixed, its own verb button beside it.
 */
function AttendanceState({ ctx }: { ctx: RaidCtx }) {
    const t = useT();
    const { data } = ctx;
    if (!expectsRaiders(data)) {
        return (
            <>
                <Badge tone="mid" tip={t("raidDetail.roster.noRolesTip")} tipSub={t("raidDetail.roster.noRolesSub")}>
                    {t("raidDetail.roster.noRoles")}
                </Badge>
                <Link className={buttonClass("ghost", "sm")} to="/settings?section=kategorien" data-tip={t("raidDetail.roster.setRoles")} data-tip-sub={t("raidDetail.roster.setRolesSub")}>
                    {t("raidDetail.roster.setRoles")}
                </Link>
            </>
        );
    }
    if (data.event.signupsKnown === false) {
        return (
            <Badge tone="mid" tip={t("raidDetail.roster.signupsUnknownTip")} tipSub={t("raidDetail.roster.signupsUnknownSub")}>
                {t("raidDetail.roster.signupsUnknown")}
            </Badge>
        );
    }
    if (data.membersError) {
        return (
            <Badge tone="bad" tip={t("raidDetail.roster.membersTip")} tipSub={t("raidDetail.roster.membersSub", { error: data.membersError })}>
                {t("raidDetail.roster.members")}
            </Badge>
        );
    }
    return null;
}

export default function RosterTab({ ctx }: { ctx: RaidCtx }) {
    const t = useT();
    const { data, openModal, openPlayer } = ctx;
    const { setup, setupError, setupFromSnapshot, attendance, event: ev } = data;
    // Who has not reacted, who is not in the plan, why that cannot be told: the orga's (a raider gets none of it)
    const orga = !!ctx.orga;
    const attendanceOk = orga && expectsRaiders(data) && ev.signupsKnown !== false && !data.membersError;
    const missing = attendanceOk ? [...attendance.missing].sort(byLabel) : [];
    const responded = useMemo(() => (attendanceOk ? attendance.responded : []), [attendanceOk, attendance.responded]);

    const players = useMemo(() => (setup?.groups || []).flatMap((g) => g.players), [setup]);
    const inSetup = useMemo(() => new Set(players.map((p) => norm(p.name))), [players]);
    // A raidplan slot only knows a character name; its reaction is found through
    // the raider→character assignment the attendance list carries.
    const statusByName = useMemo(() => {
        const m = new Map<string, SignupStatus>();
        for (const p of responded) if (p.character) m.set(norm(p.character), p.status || "signed");
        return m;
    }, [responded]);
    const notInSetup = responded.filter((p) => !p.character || !inSetup.has(norm(p.character))).sort(byLabel);

    const [missingOpen, setMissingOpen] = useState(missing.length > 0);
    const [asideOpen, setAsideOpen] = useState(false);

    const byRole = useMemo(() => {
        const m = new Map<SetupRole, SetupPlayer[]>();
        for (const p of players) {
            const role = p.role || "dps";
            m.set(role, [...(m.get(role) || []), p]);
        }
        return m;
    }, [players]);

    const statusCounts = SIGNUP_ORDER
        .map((s) => ({ status: s, n: responded.filter((p) => (p.status || "signed") === s).length }))
        .filter((x) => x.n > 0);

    const asideSummary = SIGNUP_ORDER
        .map((s) => ({ s, n: notInSetup.filter((p) => (p.status || "signed") === s).length }))
        .filter((x) => x.n)
        .map((x) => `${x.n} ${SIGNUP_META[x.s].label.toLowerCase()}`)
        .join(" · ");

    // Where the lineup comes from — only worth a line for a Raid-Helper event (its plan, or the saved snapshot);
    // an own event's signups are the tab itself, its category is in the head.
    const source = data.ownSignups
        ? ""
        : setupFromSnapshot
        ? t("raidDetail.roster.crumbSnapshot", { when: ev.isPast ? t("raidDetail.roster.snapshotRaidDay") : t("raidDetail.roster.snapshotSaved") })
        : `${t("raidDetail.roster.crumbRaidhelper")}${data.categoryName ? ` · ${t("raidDetail.roster.crumbMatched", { name: data.categoryName })}` : ""}`;

    // An own event (#288): the orga signs somebody up from here as well.
    const addRaider = ctx.canManage && data.ownSignups && ev.status !== "cancelled"
        ? (
            <Button variant="ghost" icon="roster" onClick={() => openModal("raider")} data-tip={t("raidDetail.roster.addRaider")} data-tip-sub={t("raidDetail.roster.addRaiderSub")}>
                {t("raidDetail.roster.addRaider")}
            </Button>
        )
        : null;
    // "Fehlende pingen" (POST /api/raids/ping-missing) for whom the raid's actions are open (#729)
    const pingAction = (ctx.canWrite ?? orga) && !ev.isPast && missing.length && ev.status !== "cancelled"
        ? (
            <Button variant="ghost" icon="notify" onClick={() => openModal("ping")} data-tip={t("raidDetail.roster.pingMissing")} data-tip-sub={t("raidDetail.roster.pingMissingSub")}>
                {t("raidDetail.roster.pingMissing")}<Badge tone="bad" count>{missing.length}</Badge>
            </Button>
        )
        : null;
    // No card head repeating the tab: one line with where the lineup comes from. The orga's part —
    // why the attendance check cannot run, the tab's actions and the two lists — is a zone of its
    // own below the lineup (components/ui/layout/OrgaZone.tsx); a raider sees none of it.
    const state = !orga || attendanceOk ? null : <AttendanceState ctx={ctx} />;
    const bar = source ? <div className="rd-toolbar rd-tabbar"><span className="rd-muted">{source}</span></div> : null;
    const lists = attendanceOk && (missing.length > 0 || notInSetup.length > 0);
    const allReacted = attendanceOk && !ev.isPast && !missing.length && responded.length > 0;
    const orgaPart = orga && (state || pingAction || addRaider || lists || allReacted)
        ? (
            <>
                {(state || pingAction || addRaider) && (
                    <div className="rd-toolbar rd-tabbar">
                        {state}
                        {(pingAction || addRaider) && <span className="rd-tabbar-act">{pingAction}{addRaider}</span>}
                    </div>
                )}
                {lists && (
                    <div className="rd-glist">
                        <div className={`rd-grp${missingOpen && missing.length ? " open bad" : ""}`}>
                            <IconTile icon="absences" tone={missing.length ? "bad" : "none"} />
                            <b>{t("raidDetail.roster.noReaction")}</b>
                            <Badge tone={missing.length ? "bad" : undefined} count>{missing.length}</Badge>
                            <span className="rd-grp-sub">{t("raidDetail.roster.noReactionSub")}</span>
                            {missing.length > 0 && <Expand open={missingOpen} onToggle={() => setMissingOpen((o) => !o)} showLabel={!missingOpen} />}
                        </div>
                        {missingOpen && missing.length > 0 && (
                            <div className="rd-chips">
                                {missing.map((p) => <PersonChip key={p.id} p={p} vermerke={data.vermerke} lastNames={data.lastNames} onOpen={() => openPlayer?.(personRef(p, "missing"))} />)}
                            </div>
                        )}
                        <div className={`rd-grp${asideOpen && notInSetup.length ? " open" : ""}`}>
                            <IconTile icon="spell_holy_divineintervention" tone="none" />
                            <b>{t("raidDetail.roster.notInSetup")}</b>
                            <Badge count>{notInSetup.length}</Badge>
                            <span className="rd-grp-sub">{asideSummary || t("raidDetail.roster.allInPlan")}</span>
                            {notInSetup.length > 0 && <Expand open={asideOpen} onToggle={() => setAsideOpen((o) => !o)} showLabel={!asideOpen} />}
                        </div>
                        {asideOpen && notInSetup.length > 0 && (
                            <div className="rd-chips">
                                {notInSetup.map((p) => <PersonChip key={p.id} p={p} status={p.status || "signed"} vermerke={data.vermerke} lastNames={data.lastNames} onOpen={() => openPlayer?.(personRef(p))} />)}
                            </div>
                        )}
                    </div>
                )}
                {allReacted && (
                    <p className="rd-empty"><WowIcon name="roster" size={18} />{t("raidDetail.roster.allReacted")}</p>
                )}
            </>
        )
        : null;

    return (
        <section className="panel rd-panel">
            {bar}

            {setupError && <div className="flash flash-err">{t("raidDetail.roster.setupError", { error: setupError })}</div>}

            {(players.length > 0 || statusCounts.length > 0 || missing.length > 0) && (
                <div className="rd-badges">
                    {ROLE_ORDER.filter((r) => byRole.get(r)?.length).map((r) => (
                        <Badge key={r} className="rd-role" icon={ROLE_META[r].icon} tip={`${ROLE_META[r].label} · ${byRole.get(r)!.length}`} tipSub={t("raidDetail.roster.roleSub", { spread: classSpread(byRole.get(r)!) })}>
                            {ROLE_META[r].label}<b>{byRole.get(r)!.length}</b>
                        </Badge>
                    ))}
                    {players.length > 0 && (statusCounts.length > 0 || missing.length > 0) && <span className="rd-sep" aria-hidden="true" />}
                    {statusCounts.map(({ status, n }) => (
                        <Badge key={status} tone={SIGNUP_META[status].tone}>{n} {SIGNUP_META[status].label.toLowerCase()}</Badge>
                    ))}
                    {missing.length > 0 && <Badge tone="bad">{t("raidDetail.roster.noReactionCount", { count: missing.length })}</Badge>}
                </div>
            )}

            {data.ownSignups
                ? <OwnSignupGroups signups={data.ownSignups} target={data.signupTarget} roleTargets={data.roleTargets} openPlayer={openPlayer} vermerke={data.vermerke} lastNames={data.lastNames} />
                : !setup?.total
                ? !setupError && <p className="rd-empty">{t("raidDetail.roster.noPlan")}</p>
                : (
                    <div className="rd-groups">
                        {setup.groups.map((g, gi) => (
                            <div className="rd-group" key={gi}>
                                <div className="rd-group-head"><span className="kicker">{g.label}</span><span className="rd-gh-n">{t("raidDetail.roster.groupHeadCount", { count: g.players.length })}</span></div>
                                <div className="rd-plist">
                                    {g.players.map((p, pi) => {
                                        const status = statusByName.get(norm(p.name));
                                        return (
                                            <PlayerRow
                                                key={`${p.name}-${pi}`}
                                                tip={p.name} tipSub={[p.specName, status ? SIGNUP_META[status].label : ""].filter(Boolean).join(" · ") || undefined}
                                                onOpen={openPlayer && (() => openPlayer(slotRef(p, g.label, status)))}
                                            >
                                                <SpecTile iconUrl={p.iconUrl} classColor={p.classColor} />
                                                <span className="rd-pl-text">
                                                    <span className={`rd-pname ${classColorProps(p.classColor).className || ""}`} style={classColorProps(p.classColor).style}>{shownCharacterName(p.name, data.lastNames)}</span>
                                                    <span className="rd-pspec">{p.specName}</span>
                                                </span>
                                                {status && status !== "signed" && <span className={`rd-pstat rd-pstat-${status}`}>{SIGNUP_META[status].label}</span>}
                                            </PlayerRow>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

            {orgaPart && (ctx.user ? <OrgaZone user={ctx.user}>{orgaPart}</OrgaZone> : orgaPart)}
        </section>
    );
}
