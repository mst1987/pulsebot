import { useMemo, useState } from "react";
import type { GameClass, ProfileCharacter } from "../../../api";
import { Button, Chip, Expand, RaidLoader, WowIcon } from "../../../components/ui";
import { classColorProps } from "../../../components/character/ClassSpec";
import { formatDate } from "../../../lib/format";
import { WowheadPathProvider } from "../../../lib/settings/versionLinks";
import { useLang, useT } from "../../../i18n";
import { computeCaps, type CapInfo } from "../../../lib/gearfinder/caps";
import { buildContext, compareSlots } from "../../../lib/gearfinder/compare";
import { formatNumber } from "../../../lib/gearfinder/format";
import { profileForClass, type GearWeights, type SpecProfile } from "../../../lib/gearfinder/weights";
import GearFinderBoard from "./GearFinderBoard";
import GearSearch from "./GearSearch";
import GearWeightsPanel from "./GearWeights";
import { useGearFinder, useGearWeights } from "./useGearFinder";
import "../../../styles/gearfinder.css";

// "Mein Profil" > "Gear Finder" (WoW Forever only): pick a character, read one
// answer sentence, then one row per slot with the best upgrade (variant C of the
// canvas). The weighting and the full item search are folded away below.
// The math lives in lib/gearfinder/, this file only lays it out.

function CapLine({ caps }: { caps: CapInfo[] }) {
    const t = useT();
    const lang = useLang();
    return (
        <ul className="gf-caps" aria-label={t("gearfinder.caps.aria")}>
            {caps.map((c) => {
                const name = t(`gearfinder.caps.${c.key}`);
                const text = c.key === "defense"
                    ? t("gearfinder.caps.valueDefense", { name, value: formatNumber(c.value, lang, 0), cap: c.cap })
                    : t("gearfinder.caps.valuePct", { name, value: formatNumber(c.value, lang), cap: formatNumber(c.cap, lang) });
                const tone = c.state === "capped" ? "gf-cap-ok" : c.state === "soft" ? "gf-cap-soft" : c.key === "defense" ? "gf-cap-low" : "";
                return (
                    <li key={c.key} className={["gf-cap", tone].filter(Boolean).join(" ")} tabIndex={0} data-tip={name} data-tip-sub={t(`gearfinder.caps.${c.key}Tip`)}>
                        {text}
                        {c.state === "capped" && <span className="gf-cap-state">{t("gearfinder.caps.capped")}</span>}
                        {c.state === "soft" && <span className="gf-cap-state">{t("gearfinder.caps.soft")}</span>}
                    </li>
                );
            })}
        </ul>
    );
}

function Finder({ charKey, profile, weights, setWeights }: {
    charKey: string;
    profile: SpecProfile;
    weights: GearWeights;
    setWeights: (next: GearWeights) => void;
}) {
    const t = useT();
    const { items, equipped } = useGearFinder(charKey, profile);
    const [weightsOpen, setWeightsOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const list = useMemo(() => items.data?.items ?? [], [items.data]);
    const worn = useMemo(() => equipped.data?.equipped ?? [], [equipped.data]);
    const ctx = useMemo(() => buildContext(list, worn, weights, profile), [list, worn, weights, profile]);
    const comparison = useMemo(() => compareSlots(ctx, list), [ctx, list]);

    if (items.loading || equipped.loading) return <RaidLoader compact text={t("gearfinder.loading")} />;
    if (equipped.error?.code === "not_forever") return <p className="gf-empty">{t("gearfinder.notForever")}</p>;
    const error = items.error || equipped.error;
    if (error) {
        return (
            <div className="gf-empty" role="alert">
                <p>{t("gearfinder.failed", { error: error.message })}</p>
                <Button variant="ghost" size="sm" onClick={() => { items.reload(); equipped.reload(); }}>{t("gearfinder.retry")}</Button>
            </div>
        );
    }
    if (!items.data || list.length === 0) return <p className="gf-empty">{t("gearfinder.noData")}</p>;
    const sheet = equipped.data?.sheet;
    if (!sheet || sheet.state !== "found") {
        const state = sheet?.state || "unavailable";
        return (
            <div className="gf-empty">
                <p>{t(`gearfinder.sheet.${["not_found", "not_configured"].includes(state) ? state : "unavailable"}`)}</p>
                {state === "unavailable" && <Button variant="ghost" size="sm" onClick={() => equipped.reload()}>{t("gearfinder.retry")}</Button>}
            </div>
        );
    }

    const top = comparison.top;
    const answer = top
        ? t("gearfinder.answer", { count: comparison.upgradeCount, where: t(`gearfinder.at.${top.group}`) })
        : t("gearfinder.answerNone");
    const build = items.data.build;
    const uploaded = items.data.uploadedAt ? Date.parse(items.data.uploadedAt) : NaN;
    const presetName = t(`gearfinder.weights.preset.${weights.preset}`);
    return (
        <WowheadPathProvider path={equipped.data?.wowheadPath ?? ""}>
            <p className="gf-answer">{answer}</p>
            <CapLine caps={computeCaps(ctx.totals)} />
            <div className="gf-fold">
                <Expand open={weightsOpen} onToggle={() => setWeightsOpen(!weightsOpen)} label={t("gearfinder.weights.titleWith", { preset: presetName })} />
                {weightsOpen && <GearWeightsPanel profile={profile} weights={weights} onChange={setWeights} />}
            </div>
            <GearFinderBoard comparison={comparison} />
            <div className="gf-fold">
                <Expand open={searchOpen} onToggle={() => setSearchOpen(!searchOpen)} label={t("gearfinder.search.open")} />
                {searchOpen && <GearSearch ctx={ctx} items={list} />}
            </div>
            {build !== null && build !== undefined && (
                <p className="gf-source">
                    {Number.isFinite(uploaded)
                        ? t("gearfinder.source", { build: String(build), date: formatDate(uploaded) })
                        : t("gearfinder.sourceNoDate", { build: String(build) })}
                </p>
            )}
        </WowheadPathProvider>
    );
}

/** Weights are kept per spec, so the hook sits under the profile it belongs to. */
function FinderWithWeights({ charKey, profile }: { charKey: string; profile: SpecProfile }) {
    const [weights, setWeights] = useGearWeights(profile);
    return <Finder charKey={charKey} profile={profile} weights={weights} setWeights={setWeights} />;
}

export default function GearFinderTab({ characters, classOf, charKey, onPick }: {
    /** The raider's characters of WoW Forever, in their own order. */
    characters: ProfileCharacter[];
    classOf: (c: ProfileCharacter) => GameClass | undefined;
    /** The picked character (`gf=` in the address); empty = the first supported one. */
    charKey: string;
    onPick: (key: string) => void;
}) {
    const t = useT();
    const supported = characters.filter((c) => profileForClass(c.className));
    const picked = supported.find((c) => c.key === charKey) || supported[0] || null;
    const profile = picked ? profileForClass(picked.className) : null;

    return (
        <section className="gf-tab" aria-label={t("gearfinder.title")}>
            <div className="gf-picker chip-row" role="group" aria-label={t("gearfinder.picker.aria")}>
                {characters.map((c) => {
                    const cls = classOf(c);
                    const ok = !!profileForClass(c.className);
                    const color = classColorProps(cls?.color);
                    return (
                        <Chip
                            key={c.key}
                            pressed={picked?.key === c.key}
                            disabled={!ok}
                            onClick={() => onPick(c.key)}
                            icon={<WowIcon name={c.specs[0]?.icon || cls?.icon || "inv_misc_questionmark"} size={18} />}
                            tip={ok ? c.name : t("gearfinder.picker.soon")}
                            tipSub={ok ? t(`gearfinder.spec.${profileForClass(c.className)!.id}`) : t("gearfinder.picker.soonTip")}
                        >
                            <span className={["gf-pick-name", color.className].filter(Boolean).join(" ")} style={color.style}>{c.name}</span>
                            {!ok && <span className="gf-pick-soon">{t("gearfinder.picker.soon")}</span>}
                        </Chip>
                    );
                })}
            </div>
            {!picked || !profile
                ? <p className="gf-empty">{t("gearfinder.picker.none")}</p>
                : <FinderWithWeights key={picked.key} charKey={picked.key} profile={profile} />}
        </section>
    );
}
