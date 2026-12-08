import { useState } from "react";
import { Button, Expand, NumberStepper, Segment, Switch } from "../../../components/ui";
import { useLang, useT } from "../../../i18n";
import { formatNumber } from "../../../lib/gearfinder/format";
import { STAT_KEYS, type StatKey } from "../../../lib/gearfinder/stats";
import {
    EFFECT_CATS, PRESET_IDS, applyPreset, defaultWeights, setEffectPoints, setStatWeight,
    type EffectCat, type GearWeights, type PresetId, type SpecProfile,
} from "../../../lib/gearfinder/weights";

// The weighting of the gear finder: three presets, two switches, the five main
// weights with −/+; every other stat and the effect points one fold further down.

const STEP = 0.1;
const MAX = 3;
const EFFECT_STEP = 0.5;
const EFFECT_MAX = 20;

const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v * 10) / 10));

function WeightRow({ name, value, step, max, onChange }: {
    name: string;
    value: number;
    step: number;
    max: number;
    onChange: (next: number) => void;
}) {
    const t = useT();
    const lang = useLang();
    return (
        <div className="gf-weight">
            <span className="gf-weight-name">{name}</span>
            <NumberStepper
                size="sm"
                value={value}
                min={0}
                max={max}
                step={step}
                onChange={(v) => onChange(clamp(v, max))}
                onLess={value > 0 ? () => onChange(clamp(value - step, max)) : null}
                onMore={value < max ? () => onChange(clamp(value + step, max)) : null}
                display={formatNumber(value, lang, 2)}
                ariaLabel={name}
                lessLabel={t("gearfinder.weights.less", { name })}
                moreLabel={t("gearfinder.weights.more", { name })}
            />
        </div>
    );
}

export default function GearWeights({ profile, weights, onChange }: {
    profile: SpecProfile;
    weights: GearWeights;
    onChange: (next: GearWeights) => void;
}) {
    const t = useT();
    const [othersOpen, setOthersOpen] = useState(false);
    const [effectsOpen, setEffectsOpen] = useState(false);
    const others = STAT_KEYS.filter((k) => !profile.main.includes(k));
    const statRow = (key: StatKey) => (
        <WeightRow
            key={key}
            name={t(`gearfinder.stat.${key}`)}
            value={weights.stats[key] ?? 0}
            step={STEP}
            max={MAX}
            onChange={(v) => onChange(setStatWeight(weights, key, v))}
        />
    );
    const effectRow = (cat: EffectCat) => (
        <WeightRow
            key={cat}
            name={t(`gearfinder.effect.${cat}`)}
            value={weights.effects[cat] ?? 0}
            step={EFFECT_STEP}
            max={EFFECT_MAX}
            onChange={(v) => onChange(setEffectPoints(weights, cat, v))}
        />
    );
    return (
        <div className="gf-weights">
            <div className="gf-weights-head">
                <Segment<PresetId | "custom">
                    size="sm"
                    ariaLabel={t("gearfinder.weights.aria")}
                    value={weights.preset}
                    onChange={(p) => { if (p !== "custom") onChange(applyPreset(profile, weights, p)); }}
                    options={PRESET_IDS.map((p) => ({ value: p, label: t(`gearfinder.weights.preset.${p}`), tip: t(`gearfinder.weights.presetTip.${p}`) }))}
                />
                <Switch
                    checked={weights.caps}
                    onChange={(caps) => onChange({ ...weights, caps })}
                    label={t("gearfinder.weights.caps")}
                    tip={t("gearfinder.weights.capsTip")}
                />
                <Switch
                    checked={weights.procs}
                    onChange={(procs) => onChange({ ...weights, procs })}
                    label={t("gearfinder.weights.procs")}
                    tip={t("gearfinder.weights.procsTip")}
                />
                <Button variant="ghost" size="sm" onClick={() => onChange(defaultWeights(profile))} data-tip={t("gearfinder.weights.resetTip")}>
                    {t("gearfinder.weights.reset")}
                </Button>
            </div>
            <p className="gf-weights-unit">{t("gearfinder.weights.unit")}</p>
            <div className="gf-weight-list">{profile.main.map(statRow)}</div>
            <Expand open={othersOpen} onToggle={() => setOthersOpen(!othersOpen)} label={t("gearfinder.weights.others")} />
            {othersOpen && <div className="gf-weight-list">{others.map(statRow)}</div>}
            <Expand open={effectsOpen} onToggle={() => setEffectsOpen(!effectsOpen)} label={t("gearfinder.weights.effects")} />
            {effectsOpen && (
                <>
                    <p className="gf-weights-unit">{t("gearfinder.weights.effectsUnit")}</p>
                    <div className="gf-weight-list">{EFFECT_CATS.map(effectRow)}</div>
                </>
            )}
        </div>
    );
}
