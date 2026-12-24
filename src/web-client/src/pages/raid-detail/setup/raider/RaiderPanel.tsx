// The raider panel: what the side drawer shows about the raider clicked last
// (SetupEditor.tsx). Built like the game's character window (Paperdoll), because the
// first question is "who is that and what are they wearing"; from top to bottom:
//   the name (the pencil corrects it), class, spec, role and the Discord name
//   one line with what matters most about them (raiderInfo.pointsOf, a fixed order),
//     under it the other points - or the quality of the gear when there are none
//   the character window with an enchant check on every item
//   the facts as a table, each always at its place (RaiderFacts)
//   what they bring, another character or spec to play, and the folded lines (the logs start open)
//   the actions, pinned at the bottom (RaiderActions)
// It scrolls inside itself and never moves the actions. The hover info beside a line
// is the short form (SlotTip.tsx).
import { Fragment, useState } from "react";
import type { RaidLogs, SetupAttendance, SetupCharacter, SetupPerson, StoredSetup } from "../../../../api";
import type { VermerkNote, VermerkShort } from "../../../../api/roster/vermerke";
import { classColorProps } from "../../../../components/character/ClassSpec";
import { IconButton } from "../../../../components/ui/Button";
import WowIcon from "../../../../components/ui/icons/WowIcon";
import { CrownIcon, EditIcon } from "../../../../components/ui/icons/icons";
import { useT } from "../../../../i18n";
import { itemQualityProps } from "../../../../lib/wow/itemQuality";
import { wowIconUrl } from "../../../../lib/wow/wowIcon";
import { classLabel, roleLabel, specLabel } from "../../../../lib/wow/wowNames";
import SpecTile from "../../SpecTile";
import { reasonsOf, specText, statusLabel } from "../setupText";
import type { SlotLead } from "../SlotTip";
import { Paperdoll } from "./Paperdoll";
import { RaiderActions, type RaiderActionSet } from "./RaiderActions";
import { RaiderBrings, RaiderFacts, type Place } from "./RaiderFacts";
import { RaiderFolds } from "./RaiderFolds";
import { enchantLine, pointsOf, qualityCounts } from "./raiderInfo";
import { useRaiderData } from "./useRaiderData";

/** "Magier (Feuer), Fernkampf" */
function whatTheyPlay(p: SetupPerson, offSpec: string): string {
    const cls = classLabel(p.classId, p.classLabel);
    const spec = specText(p);
    return [spec && cls ? `${cls} (${spec})` : cls || spec, p.role ? roleLabel(p.role) : "", p.main === false ? offSpec : ""].filter(Boolean).join(", ");
}

export type RaiderPanelProps = {
    eventId: string;
    /** "So 06.12., Barrow Deeps" */
    raid: string;
    p: SetupPerson; setup: StoredSetup; place: Place;
    attendance: SetupAttendance | undefined;
    signup?: { at: number; comment: string };
    /** the person's note in short (#981) - `mayVermerke`: the answer came past maySeeShort */
    vermerk?: VermerkShort; mayVermerke?: boolean; canOpenVermerke?: boolean;
    /** the notes with their text - only with the area "vermerke" */
    vermerkNotes?: VermerkNote[];
    extra: string[]; onExtra?: (role: "tank" | "healer", on: boolean) => void;
    onSpec?: (specKey: string) => void;
    /** "Charakter wechseln" (#293): play another character they signed up with — groups and bench, not "Angemeldet". */
    onCharacter?: (c: SetupCharacter) => void;
    lead?: SlotLead;
    /** what Warcraft Logs says about the raid's bosses, for everybody here */
    logs?: RaidLogs | null;
    actions: RaiderActionSet;
    pinned: boolean;
    /** the pencil beside the name, only for who may change profiles; it needs the character's key in the profile */
    mayRename: boolean; onRename: (profileKey: string) => void;
    onCopied: (ok: boolean) => void;
    /** a night of "Verlauf" was decided: the editor fetches its attendance figures again (tile, tooltip) */
    onAttendanceChanged?: () => void;
};

function PanelOf({ eventId, raid, p, setup, place, attendance, signup, vermerk, vermerkNotes, mayVermerke = false, canOpenVermerke = false, extra, onExtra, onSpec, onCharacter, lead, logs, actions, pinned, mayRename, onRename, onCopied, onAttendanceChanged, folds, onFold }: RaiderPanelProps & { folds: Record<string, boolean>; onFold: (key: string) => void }) {
    const t = useT();
    const { gear, history } = useRaiderData(eventId, p);
    const reasons = reasonsOf(p);
    const color = classColorProps(p.classColor);
    const key = gear.data?.profileKey;
    const rename = mayRename && key ? () => onRename(key) : undefined;
    const points = pointsOf(p, { confirmation: actions.confirmation, vermerk, gear: gear.data, history: history.data });
    const [first, ...more] = points;
    const found = gear.data?.state === "found" && gear.data.gear.length > 0 ? gear.data : null;
    const calm = (found && enchantLine(found.enchants)) || t("setup.panel.nothing");
    const known = first || ((gear.data || gear.error) && !gear.checking);
    const under = more.length ? more.map((m) => m.text).join(" · ") : first?.key === "armory" ? t("setup.panel.notChecked") : "";
    const qualities = !more.length && found ? qualityCounts(found) : [];
    const others = (p.characters || []).filter((c) => c.character.toLowerCase() !== p.character.toLowerCase());
    const specs = onSpec && (p.classSpecs || []).length > 1 ? p.classSpecs! : [];

    return (
        <aside className={`rdr${pinned ? " rdr-pinned" : ""}`} aria-label={t("setup.person.tip.aria")} aria-live="polite">
            <header className="rdr-head">
                <h2>
                    <span className={color.className} style={color.style}>{p.character}</span>
                    {mayRename && (
                        <IconButton
                            size="sm" tone="ghost" icon={<EditIcon />} tip={t("setup.gear.rename")} disabled={!rename} onClick={rename}
                            tipSub={key === "" ? t("setup.gear.notInProfile") : t("setup.gear.renameSub")}
                        />
                    )}
                    {p.leader && <span className="se-tip-lead" role="img" aria-label={t("setup.leader.is")} data-tip={t("setup.leader.is")} data-tip-sub={t("setup.leader.isSub")}><CrownIcon /></span>}
                </h2>
                <p>{whatTheyPlay(p, t("setup.person.offSpec"))}</p>
                <p>
                    {p.name && <span>@{p.name}</span>}
                    {pinned && <span className="rdr-pin" data-tip={t("setup.person.tip.pinnedSub")}>{t("setup.person.tip.pinned")}</span>}
                </p>
            </header>
            <div className="rdr-scroll">
                <div className="rdr-first">
                    {known
                        ? <b className={first?.tone ? `rdr-${first.tone}` : undefined} data-tip={first?.key === "raidId" ? first.text : undefined} data-tip-sub={first?.key === "raidId" ? t("setup.raidId.sub") : undefined}>{first ? first.text : calm}</b>
                        : <b className="rdr-muted">…</b>}
                    <span className="rdr-muted" data-tip={more.length > 1 ? under : undefined}>
                        {qualities.length ? qualities.map((q, i) => <Fragment key={q.quality}>{i > 0 && ", "}<span {...itemQualityProps(q.quality)}>{q.text}</span></Fragment>) : under}
                    </span>
                </div>
                <Paperdoll p={p} gear={gear.data} failed={!!gear.error} loading={!gear.data && !gear.error} onRetry={() => void gear.reload()} onRename={rename} />
                <RaiderFacts
                    p={p} place={place} confirmation={actions.confirmation} attendance={attendance} signup={signup} history={history.data} historyFailed={!!history.error}
                    vermerk={vermerk} vermerkNotes={vermerkNotes} mayVermerke={mayVermerke} canOpenVermerke={canOpenVermerke}
                />
                <RaiderBrings p={p} setup={setup} />
                {onCharacter && others.length > 0 && (
                    <div className="rdr-line rdr-line-chars">
                        <span data-tip={t("setup.chars.switch")} data-tip-sub={t("setup.chars.switchSub")}>{t("setup.chars.switch")}</span>
                        <div className="se-tip-chars">
                            {others.map((c) => {
                                const spec = specLabel(c.spec, c.specLabel || c.spec);
                                const cc = classColorProps(c.classColor);
                                return (
                                    <button
                                        key={c.character} type="button" className="se-tip-char"
                                        aria-label={t("setup.chars.switchTo", { character: c.character, spec })}
                                        data-tip={t("setup.chars.switchTo", { character: c.character, spec })}
                                        data-tip-sub={c.priority > 0 ? t("setup.chars.also", { n: c.priority + 1 }) : t("setup.chars.first")}
                                        onClick={() => onCharacter(c)}
                                    >
                                        <SpecTile iconUrl={c.specIcon ? wowIconUrl(c.specIcon, 36) : undefined} classColor={c.classColor} />
                                        <span className="se-tip-char-text">
                                            <span className={cc.className} style={cc.style}>{c.character}</span>
                                            <small>{[spec, c.role ? roleLabel(c.role) : "", statusLabel(c.status)].filter(Boolean).join(" · ")}</small>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                {specs.length > 0 && (
                    <div className="rdr-line">
                        <span data-tip={t("setup.person.tip.playsAs")} data-tip-sub={t("setup.person.tip.playsAsSub")}>{t("setup.person.tip.playsAs")}</span>
                        <div className="se-tip-specs">
                            {specs.map((sp) => (
                                <button
                                    key={sp.key} type="button" className={`se-tip-spec${sp.key === p.spec ? " is-on" : ""}`} aria-pressed={sp.key === p.spec}
                                    aria-label={`${specLabel(sp.key, sp.label)} · ${roleLabel(sp.role)}`}
                                    data-tip={specLabel(sp.key, sp.label)} data-tip-sub={roleLabel(sp.role)} onClick={() => onSpec!(sp.key)}
                                >
                                    <WowIcon name={sp.icon || "inv_misc_questionmark"} size={22} />
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <RaiderFolds p={p} raid={raid} logs={logs} gear={gear.data} history={history.data} onHistoryChanged={() => { void history.reload(); onAttendanceChanged?.(); }} reasons={reasons} extra={extra} onExtra={onExtra} lead={lead} onCopied={onCopied} open={folds} onToggle={onFold} />
            </div>
            <RaiderActions a={actions} />
        </aside>
    );
}

/** The panel of one raider starts afresh (top of the page, their own gear); only which lines are folded open stays. `version` = ask again for the same one. */
export function RaiderPanel({ version, ...props }: RaiderPanelProps & { version: number }) {
    const [folds, setFolds] = useState<Record<string, boolean>>({ logs: true });
    return <PanelOf key={`${props.p.userId}|${props.p.character}|${version}`} {...props} folds={folds} onFold={(k) => setFolds((o) => ({ ...o, [k]: !o[k] }))} />;
}
