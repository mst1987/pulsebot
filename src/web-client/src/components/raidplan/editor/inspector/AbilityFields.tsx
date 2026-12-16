import type { CatalogAbility, RaidplanBoard, RaidplanZone } from "../../../../api";
import { ABILITY_DEFAULTS, CONE_SPAN, abilityForm, abilitySize, maxRadius, normAngle, updateZone, withRadius, zoneRadius } from "../../../../lib/raidplan";
import { Stepper } from "../anim/AnimParts";
import { useT } from "../../../../i18n";

/**
 * A boss ability's size in yards (docs/raidplan/abilities.md): the radius with − / +, for a cone also its opening and
 * direction. The outline stays round; a size the catalog does not know is marked as estimated, one the board cannot hold as capped.
 */
export default function AbilityFields({ zone, ability, aspect, dis, edit }: {
    zone: RaidplanZone;
    /** the catalog entry the zone came from (undefined = not in this version's catalog any more) */
    ability?: CatalogAbility;
    /** the board's width / height on the ground (not the squeezed oblique canvas) */
    aspect: number;
    dis: boolean;
    edit: (fn: (b: RaidplanBoard) => RaidplanBoard, merge?: boolean) => void;
}) {
    const t = useT();
    const id = zone.id;
    const cone = zone.shape === "cone";
    const size = ability ? abilitySize(ability, aspect) : { estimated: [], capped: null };
    const mark = (estimated: boolean) => estimated && <span className="rp-muted rp-ab-note">{t("raidBoard.ability.estimated")}</span>;
    return (
        <div className="rp-ab-fields">
            <div className="rp-field">
                <span className="rp-kicker">{cone ? t("raidBoard.ability.length") : t("raidBoard.ability.radius")}</span>
                <Stepper
                    value={zoneRadius(zone)} min={1} max={maxRadius(aspect)} step={1} unit="yd" disabled={dis}
                    label={cone ? t("raidBoard.ability.length") : t("raidBoard.ability.radius")}
                    onChange={(v) => edit((b) => updateZone(b, id, withRadius(zone, v, aspect)), true)}
                />
                {mark(size.estimated.includes("radius") || size.estimated.includes("length"))}
                {size.capped != null && ability && abilityForm(ability) !== "rect" && (
                    <span className="rp-muted rp-ab-note" data-capped={size.capped}>{t("raidBoard.ability.capped", { max: maxRadius(aspect), n: size.capped })}</span>
                )}
            </div>
            {cone && (
                <>
                    <div className="rp-field">
                        <span className="rp-kicker">{t("raidBoard.ability.angle")}</span>
                        <Stepper
                            value={zone.arcSpan ?? ABILITY_DEFAULTS.angle} min={CONE_SPAN.min} max={CONE_SPAN.max} step={CONE_SPAN.step} unit="°" disabled={dis}
                            label={t("raidBoard.ability.angle")}
                            onChange={(v) => edit((b) => updateZone(b, id, { arcSpan: v }), true)}
                        />
                        {mark(size.estimated.includes("angle"))}
                    </div>
                    <div className="rp-field">
                        <span className="rp-kicker">{t("raidBoard.ability.turn")}</span>
                        <Stepper
                            value={zone.rotation ?? 0} min={0} max={345} step={15} unit="°" disabled={dis}
                            label={t("raidBoard.ability.turn")}
                            onChange={(v) => edit((b) => updateZone(b, id, { rotation: normAngle(v) }), true)}
                        />
                    </div>
                </>
            )}
        </div>
    );
}
