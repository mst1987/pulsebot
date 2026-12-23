// The figures behind the setup's summary, pure: the roles against the plan, the
// switches as they are set. The bar's counts, the summary line and
// the "Details" tiles all read these (Summary.tsx, SetupEditor.tsx).
import type { SetupEditorData, StoredSetup } from "../../../api";
import { dpsCheck, roleTarget } from "../../../lib/signups/setupEditor";
import { rolePluralLabel } from "../../../lib/wow/wowNames";
import { t } from "../../../i18n";

/** One role against the plan: a big tile in the details; `missing` (up to the least the plan asks for) and `over` (above its most) make the bar's sentence. */
export type RoleFigure = { key: string; label: string; value: number; target: string; ok: boolean; missing: number; over: number; tip: string };

/** Tanks, Heiler and DD against the plan — the bar's counts and the details' tiles read the same numbers. */
export function roleFigures(setup: StoredSetup): RoleFigure[] {
    const { checks } = setup;
    const roles = checks.roles || {};
    const tank = roles.tank || { count: 0, min: 0, max: 0, ok: true };
    const healer = roles.healer || { count: 0, min: 0, max: 0, ok: true };
    const dps = dpsCheck(roles);
    // the places the plan leaves for damage dealers: size minus the planned tanks and healers
    const dpsTarget = checks.size.size ? Math.max(0, checks.size.size - (tank.max ?? tank.min) - (healer.max ?? healer.min)) : 0;
    const short = (c?: { count: number; min: number }) => (c ? Math.max(0, c.min - c.count) : 0);
    const over = (c: { count: number; max: number | null }) => (c.max === null || c.max === undefined ? 0 : Math.max(0, c.count - c.max));
    return [
        { key: "tank", label: rolePluralLabel("tank"), value: tank.count, target: roleTarget(tank), ok: tank.ok, missing: short(tank), over: over(tank), tip: t("setup.summary.planTip") },
        { key: "healer", label: rolePluralLabel("healer"), value: healer.count, target: roleTarget(healer), ok: healer.ok, missing: short(healer), over: over(healer), tip: t("setup.summary.planTip") },
        {
            key: "dps", label: t("setup.summary.dps"), value: dps.count, target: dpsTarget ? String(dpsTarget) : "", ok: dps.ok && dps.count >= dpsTarget,
            missing: Math.max(0, dpsTarget - dps.count, short(roles.melee) + short(roles.ranged)), over: 0,
            tip: t("setup.summary.dpsTip", { melee: roles.melee?.count || 0, ranged: roles.ranged?.count || 0 }),
        },
    ];
}

/**
 * The raid's leader (#1036): "Leader 1/1", green with one, red without — only for a raid with a
 * leader rule (`checks.leader`); null otherwise. More than one never shows: the proposal marks one.
 */
export function leaderFigure(setup: StoredSetup): RoleFigure | null {
    const lead = setup.checks.leader;
    if (!lead) return null;
    return {
        key: "leader", label: t("setup.leader.figure"), value: Math.min(lead.count, 1), target: "1", ok: lead.ok, missing: lead.ok ? 0 : 1, over: 0,
        tip: lead.ok ? t("setup.leader.figureOk") : t("setup.leader.figureMissing", { count: lead.candidates.length }),
    };
}

/** The switches as the setup and the event set them: fairness, wishes, "nicht zusammen" (only with such pairs). */
export function summaryOptions(data: SetupEditorData, setup: StoredSetup) {
    return {
        fairness: typeof setup.options?.fairness === "boolean" ? setup.options.fairness : data.event.fairness,
        wishes: typeof setup.options?.wishes === "boolean" ? setup.options.wishes : data.event.wishes,
        // "nicht zusammen": only when there are such pairs among the signups; counts, never names
        avoid: setup.options?.avoid === true,
        avoidTotal: Math.max(data.avoidPairs || 0, setup.checks.avoid?.total || 0),
    };
}
