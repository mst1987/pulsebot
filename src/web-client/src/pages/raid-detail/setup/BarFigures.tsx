// The figures of the setup's bar: ONE large number (who is placed), one sentence
// saying what is still missing — a role that is complete is not mentioned — and
// one quiet line with the setup's state, the confirmations and what else is worth
// a word (more signups than places, fixed places). No fields, no badges: the only
// colour is on what is missing or what the orga has to act on. Every role with its
// target stands in the number's tooltip and in "Details".
import { Fragment, type ReactNode } from "react";
import type { SetupEditorData, StoredSetup } from "../../../api";
import { publishHint, setupState } from "../../../lib/signups/setupEditor";
import { useT } from "../../../i18n";
import { leaderFigure, roleFigures, type RoleFigure } from "./summaryFigures";
import { clock, dateTime } from "./setupText";

/** "32 von 40 Plätzen besetzt"; the tooltip lists every role against its target and the bench. */
export function PlacedFigure({ setup }: { setup: StoredSetup }) {
    const t = useT();
    const { count, size } = setup.checks.size;
    const roles = roleFigures(setup).map((f) => (f.target
        ? t("setup.summary.statTipTarget", { label: f.label, value: f.value, target: f.target })
        : t("setup.summary.statTip", { label: f.label, value: f.value })));
    return (
        <span
            className="se-placed" data-tip={size ? t("setup.bar.places", { count, size }) : t("setup.bar.placed")}
            data-tip-sub={[...roles, ...(size ? [t("setup.editor.placesSub", { count, size, bench: setup.bench.length })] : [])].join("\n")}
        >
            <b>{count}</b> <span>{size ? t("setup.bar.ofPlaces", { size }) : t("setup.bar.placed")}</span>
        </span>
    );
}

/** "2 Heiler", "6 DD und 1 Leader": the parts with commas, "und" before the last one. */
function Enumeration({ parts, and }: { parts: { key: string; node: ReactNode }[]; and: string }) {
    return (
        <>
            {parts.map((p, i) => (
                <Fragment key={p.key}>
                    {i > 0 && (i === parts.length - 1 ? ` ${and} ` : ", ")}
                    {p.node}
                </Fragment>
            ))}
        </>
    );
}

/** "Es fehlen 2 Heiler und 6 DD" — only what is missing, then who is too many; with nothing missing one calm sentence. */
export function MissingLine({ setup }: { setup: StoredSetup }) {
    const t = useT();
    const lead = leaderFigure(setup);
    const figures = [...roleFigures(setup), ...(lead ? [lead] : [])];
    const part = (f: RoleFigure, count: number, tone: "bad" | "mid") => ({
        key: f.key,
        node: (
            <b
                className={`se-gap se-gap-${tone}`} data-tip-sub={f.tip}
                data-tip={f.target ? t("setup.summary.statTipTarget", { label: f.label, value: f.value, target: f.target }) : t("setup.summary.statTip", { label: f.label, value: f.value })}
            >
                {t(`setup.bar.role.${f.key}`, { count })}
            </b>
        ),
    });
    const missing = figures.filter((f) => f.missing > 0);
    const over = figures.filter((f) => f.over > 0);
    const free = Math.max(0, setup.checks.size.size - setup.checks.size.count);
    const and = t("setup.bar.and");
    return (
        <span className="se-missing">
            {missing.length > 0 && (
                <>
                    {t("setup.bar.missing", { count: missing.reduce((sum, f) => sum + f.missing, 0) })}{" "}
                    <Enumeration parts={missing.map((f) => part(f, f.missing, "bad"))} and={and} />
                </>
            )}
            {!missing.length && !over.length && (free > 0 ? t("setup.bar.freeLeft", { count: free }) : t("setup.bar.complete"))}
            {over.length > 0 && (
                <>
                    {missing.length > 0 && ", "}
                    <Enumeration parts={over.map((f) => part(f, f.over, "mid"))} and={and} /> {t("setup.bar.tooMany")}
                </>
            )}
        </span>
    );
}

/**
 * The setup's ONE state (`setupState`): "Entwurf", "Freigegeben, nicht gepostet",
 * "Gepostet, Stand 2" … — never "Gepostet" beside "noch nicht gepostet". What the
 * post will do or did (#290: channel, DMs, failures, an outdated message) is its
 * tooltip; while the DMs run the state says so. Coloured only where the orga has
 * something to do (changed, not posted, failed, outdated).
 */
export function StateText({ setup, publish }: { setup: StoredSetup; publish: SetupEditorData["publish"] }) {
    const t = useT();
    const state = setupState(setup, publish);
    const hint = publishHint(publish, setup.status === "approved", clock);
    const lines: string[] = [];
    if (hint) lines.push(hint.text);
    if (state.key === "draft") {
        lines.push(t("setup.status.draftSub"));
        if (setup.origin === "auto") lines.push(setup.updatedAt ? t("setup.status.autoSubAt", { time: dateTime(setup.updatedAt) }) : t("setup.status.autoSub"));
    } else if (state.key === "changed") {
        lines.push(setup.approved ? t("setup.status.changedSubSince", { time: dateTime(setup.approved.approvedAt) }) : t("setup.status.changedSub"));
    } else if (state.key === "posted" && setup.approvedAt) {
        lines.push(t("setup.status.approvedSubSince", { time: dateTime(setup.approvedAt) }));
    }
    if (hint && hint.sub) lines.push(hint.sub);
    const calm = state.key === "draft" || state.key === "posted";
    return (
        <span className={`se-state${calm ? "" : ` se-state-${state.key === "error" ? "bad" : "mid"}`}`} data-tip={state.label} data-tip-sub={lines.filter(Boolean).join("\n")}>
            {hint && hint.running ? `${state.label}, ${t("setup.state.dmsRunning")}` : state.label}
        </span>
    );
}

/** One further sentence of the quiet line, its explanation in the tooltip. */
export type BarNote = { key: string; text: string; tip: string; tipSub?: string };

/** The bar's left side: the number, what is missing, the state. `pick` lies over the two lines while a raider is picked, so the bar keeps its height. */
export function BarFigures({ setup, publish, notes, pick }: { setup: StoredSetup; publish: SetupEditorData["publish"]; notes: BarNote[]; pick?: string }) {
    const t = useT();
    return (
        <div className="se-figures" role="group" aria-label={t("setup.bar.countsAria")}>
            <PlacedFigure setup={setup} />
            <div className={`se-bar-swap${pick ? " se-swapped" : ""}`}>
                <div className="se-bar-lines">
                    <MissingLine setup={setup} />
                    <span className="se-bar-notes">
                        <StateText setup={setup} publish={publish} />
                        {notes.map((n) => <Fragment key={n.key}>. <span data-tip={n.tip} data-tip-sub={n.tipSub}>{n.text}</span></Fragment>)}
                    </span>
                </div>
                {pick && <span className="se-bar-pick">{pick}</span>}
            </div>
        </div>
    );
}
