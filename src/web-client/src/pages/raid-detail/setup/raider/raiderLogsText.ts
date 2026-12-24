// The words and colours of a raider's Warcraft Logs values (RaiderLogs.tsx, RaiderFolds.tsx).
import type { CharacterLogs, RaidLogs } from "../../../../api";
import type { useT } from "../../../../i18n";
import { formatDayMonth } from "../../../../lib/format";
import { specLabel } from "../../../../lib/wow/wowNames";

/** Warcraft Logs' colour steps for a percentile. */
export function parseClass(percent: number): string {
    if (percent >= 100) return "parse-gold";
    if (percent >= 99) return "parse-pink";
    if (percent >= 95) return "parse-orange";
    if (percent >= 75) return "parse-purple";
    if (percent >= 50) return "parse-blue";
    return percent >= 25 ? "parse-green" : "parse-grey";
}

type T = ReturnType<typeof useT>;

/** Why there are no values for a character, in a sentence. */
export function whyNone(t: T, c: CharacterLogs): string {
    if (c.state === "waiting") return t("setup.logs.waiting");
    if (c.state === "not_found") return t("setup.logs.notFound");
    return t("setup.logs.none", { spec: specLabel(c.spec, c.specLabel) });
}

/** The same beside an other character, in two words - or its bosses. */
export function standing(t: T, c: CharacterLogs, bosses: number): string {
    if (c.state === "ok") return t("setup.logs.killedShort", { killed: c.killed, total: bosses });
    return t(c.state === "waiting" ? "setup.logs.waitingShort" : "setup.logs.noneShort");
}

/** What the panel's folded line says. */
export function logsGist(t: T, logs: RaidLogs, own: CharacterLogs | null): string {
    if (!own) return "";
    if (own.state !== "ok") return whyNone(t, own);
    return [t("setup.logs.killed", { killed: own.killed, total: logs.bosses.length }), own.lastAt ? t("setup.logs.last", { date: formatDayMonth(own.lastAt) }) : ""].filter(Boolean).join(", ");
}
