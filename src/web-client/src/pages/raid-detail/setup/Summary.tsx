import type { ReactNode } from "react";
import type { SetupEditorData, StoredSetup } from "../../../api";
import { useT } from "../../../i18n";
import Badge from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { setupCoverage } from "../../../lib/signups/setupBuffs";
import { BuffIcons, BuffList } from "./BuffOverview";
import { leaderFigure, roleFigures, summaryOptions } from "./summaryFigures";
import { LootPanel } from "./LootPanel";

function Stat({ label, value, target, ok, tip }: { label: string; value: number; target: string; ok: boolean; tip: string }) {
    const t = useT();
    return (
        <div className={`se-stat${ok ? "" : " se-off"}`} data-tip={target ? t("setup.summary.statTipTarget", { label, value, target }) : t("setup.summary.statTip", { label, value })} data-tip-sub={tip}>
            <span className="se-stat-v">{value}{target && <small>/{target}</small>}</span>
            <span className="kicker">{label}</span>
        </div>
    );
}

/**
 * The slim strip right above the groups: raid buffs, party buffs and boss debuffs as
 * icons (grey = missing, the tooltip says who brings them), so a move shows at once
 * where it is made — and "Details", which opens the lists and switches (`Summary`).
 * Every icon keeps its place, so the strip never changes its height.
 */
export function BuffBar({ data, setup, onDetails }: { data: SetupEditorData; setup: StoredSetup; onDetails: () => void }) {
    const t = useT();
    const cover = setupCoverage(data, setup);
    return (
        <section className="se-buffbar" aria-label={t("setup.buffs.aria")}>
            <div className="se-covers">
                <BuffIcons title={t("setup.buffs.raid")} tip={t("setup.buffs.raidTip")} list={cover.raid} shortNames={data.lastNames} />
                <BuffIcons title={t("setup.buffs.party")} tip={t("setup.buffs.partyTip")} list={cover.party} calm shortNames={data.lastNames} />
                <BuffIcons title={t("setup.buffs.debuffs")} tip={t("setup.buffs.debuffsTip")} list={cover.debuffs} calm shortNames={data.lastNames} />
            </div>
            <Button variant="ghost" size="sm" onClick={onDetails}>{t("setup.line.details")}</Button>
        </section>
    );
}

/**
 * The line under "Angemeldet": "Fairness an · 2 von 3 Wünschen erfüllt" and the hints,
 * with "Ändern" to the same dialog as "Details" — the switches are in there.
 */
export function SummaryLine({ data, setup, onDetails }: { data: SetupEditorData; setup: StoredSetup; onDetails: () => void }) {
    const t = useT();
    const opts = summaryOptions(data, setup);
    const { wishes } = setup.checks;
    const together = setup.checks.avoid?.together || 0;
    return (
        <div className="se-sumline" aria-label={t("setup.line.aria")}>
            <span data-tip={t("setup.summary.fairness")} data-tip-sub={t("setup.summary.fairnessSub")}>
                {t("setup.summary.fairness")} <b>{opts.fairness ? t("setup.line.on") : t("setup.line.off")}</b>
            </span>
            <span className="se-sumline-dot" aria-hidden="true">·</span>
            <span data-tip={t("setup.summary.wishes")} data-tip-sub={t("setup.summary.wishesSub")}>
                {opts.wishes ? t("setup.line.wishesMet", { met: wishes.met, total: wishes.total }) : t("setup.line.wishesOff")}
            </span>
            {opts.avoidTotal > 0 && (
                <>
                    <span className="se-sumline-dot" aria-hidden="true">·</span>
                    <span data-tip={t("setup.summary.avoid")} data-tip-sub={t("setup.summary.avoidSub", { count: opts.avoidTotal })}>
                        {t("setup.summary.avoid")} <b>{opts.avoid ? t("setup.line.on") : t("setup.line.off")}</b>
                        {opts.avoid && together > 0 && <> ({t("setup.summary.avoidTogether", { count: together })})</>}
                    </span>
                </>
            )}
            {setup.checks.loot?.on && (
                <>
                    <span className="se-sumline-dot" aria-hidden="true">·</span>
                    <span data-tip={t("setup.loot.lineTip")} data-tip-sub={t("setup.loot.lineSub")}>
                        {t("setup.loot.line", { count: setup.checks.loot.conflicts })}
                    </span>
                </>
            )}
            {setup.warnings.length > 0 && (
                <>
                    <span className="se-sumline-dot" aria-hidden="true">·</span>
                    <Badge tone="mid" tip={t("setup.summary.hintsTip")} tipSub={setup.warnings.join("\n")}>{t("setup.summary.hints", { count: setup.warnings.length })}</Badge>
                </>
            )}
            <Button variant="ghost" size="sm" className="se-sumline-btn" onClick={onDetails}>{t("setup.line.change")}</Button>
        </div>
    );
}

/** One switch of the proposal: what it is and how it stands on the left, the switch at the right edge of every row. */
function Option({ label, sub, cap, on, busy, aria, onChange }: {
    label: string; sub: string; cap?: ReactNode; on: boolean; busy: boolean; aria: string; onChange: () => void;
}) {
    return (
        <div className="se-opt">
            <span className="se-opt-text">
                <span className="se-opt-label" data-tip={label} data-tip-sub={sub}>{label}</span>
                {cap && <small>{cap}</small>}
            </span>
            <label className="switch">
                <input type="checkbox" checked={on} disabled={busy} onChange={onChange} aria-label={aria} />
                <span className="switch-track"><span className="switch-thumb" /></span>
            </label>
        </div>
    );
}

/**
 * "Details" of the buff strip: roles and leader side by side, then two columns —
 * raid and party buffs with who brings them | boss debuffs and the proposal's switches.
 */
export function Summary({ data, setup, busy, onFairness, onWishes, onAvoid, onLoadLoot, lootReady = false, onLootPropose }: {
    data: SetupEditorData;
    setup: StoredSetup;
    busy: boolean;
    onFairness: (on: boolean) => void;
    onWishes: (on: boolean) => void;
    onAvoid: (on: boolean) => void;
    /** "Loot-Daten laden" (#1037) — only a raid group's orga gets `data.loot` */
    onLoadLoot?: () => void;
    /** the loot job just finished: offer a new proposal instead of proposing on its own */
    lootReady?: boolean;
    onLootPropose?: () => void;
}) {
    const t = useT();
    const { checks } = setup;
    const [tank, healer, dps] = roleFigures(setup);
    const lead = leaderFigure(setup);
    const cover = setupCoverage(data, setup);
    const { fairness, wishes: wishesOn, avoid: avoidOn, avoidTotal } = summaryOptions(data, setup);
    return (
        <aside className="se-side" aria-label={t("setup.summary.aria")}>
            <div className="se-stats">
                {[tank, healer, dps, ...(lead ? [lead] : [])].map((f) => <Stat key={f.key} label={f.label} value={f.value} target={f.target} ok={f.ok} tip={f.tip} />)}
            </div>
            <div className="se-details">
                <div className="se-details-col">
                    <BuffList title={t("setup.buffs.raid")} tip={t("setup.buffs.raidTip")} list={cover.raid} shortNames={data.lastNames} />
                    <BuffList title={t("setup.buffs.party")} tip={t("setup.buffs.partyTip")} list={cover.party} calm shortNames={data.lastNames} />
                </div>
                <div className="se-details-col">
                    <BuffList title={t("setup.buffs.debuffs")} tip={t("setup.buffs.debuffsTip")} list={cover.debuffs} calm shortNames={data.lastNames} />
                    <section className="se-blist" aria-label={t("setup.buffs.options")}>
                        <h3 className="se-blist-head">{t("setup.buffs.options")}</h3>
                        <Option
                            label={t("setup.summary.fairness")} sub={t("setup.summary.fairnessSub")} cap={t("setup.summary.fairnessCap")}
                            on={fairness} busy={busy} aria={t("setup.summary.fairnessAria")} onChange={() => onFairness(!fairness)}
                        />
                        {/* wishes are a switch of their own: the raiders' "gerne zusammen mit" from their profiles, considered only while it is on */}
                        <Option
                            label={t("setup.summary.wishes")} sub={t("setup.summary.wishesSub")}
                            cap={wishesOn ? t("setup.summary.wishesCapOn", { met: checks.wishes.met, total: checks.wishes.total }) : t("setup.summary.wishesCapOff")}
                            on={wishesOn} busy={busy} aria={t("setup.summary.wishesAria")} onChange={() => onWishes(!wishesOn)}
                        />
                        {avoidTotal > 0 && (
                            <Option
                                label={t("setup.summary.avoid")} sub={t("setup.summary.avoidSub", { count: avoidTotal })}
                                cap={avoidOn && !!checks.avoid?.together && (
                                    <Badge tone="mid" tip={t("setup.summary.avoidTogetherTip")} tipSub={t("setup.summary.avoidTogetherSub")}>
                                        {t("setup.summary.avoidTogether", { count: checks.avoid.together })}
                                    </Badge>
                                )}
                                on={avoidOn} busy={busy} aria={t("setup.summary.avoidAria")} onChange={() => onAvoid(!avoidOn)}
                            />
                        )}
                    </section>
                </div>
            </div>
            {!!setup.warnings.length && (
                <Badge tone="mid" tip={t("setup.summary.hintsTip")} tipSub={setup.warnings.join("\n")}>{t("setup.summary.hints", { count: setup.warnings.length })}</Badge>
            )}
            {data.loot && onLoadLoot && <LootPanel status={data.loot} check={checks.loot} busy={busy} onLoad={onLoadLoot} ready={lootReady} onPropose={onLootPropose} shortNames={data.lastNames} />}
        </aside>
    );
}
