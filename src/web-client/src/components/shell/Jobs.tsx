import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from "react";
import WowIcon from "../ui/icons/WowIcon";
import { IconButton } from "../ui/Button";
import { AlertIcon, CheckIcon, XIcon } from "../ui/icons/icons";
import { t as translate, useT } from "../../i18n";

// Background jobs + their toasts.
//
// Long admin actions (a CLA/RPB evaluation, a report build, a log-channel scan,
// filling a raidsheet) used to hold their page hostage: the button spun, the
// list was stale until it came back, and leaving the page threw the result
// away. They live here instead — the provider sits above the router, so a job
// started on the CLA page keeps running (and keeps reporting) while the admin
// works somewhere else. The only UI a running job occupies is its toast.
//
// The server already runs the slow analyses detached (src/web/evalJobs.js) and
// is polled; this is the client-side half that owns the pending promise.

export type JobState = "running" | "done" | "error" | "warn";

export type BackgroundJob = {
    id: number;
    /** Short action name, e.g. "RPB-Auswertung". */
    label: string;
    /** What it runs on, e.g. the log title. Shown under the label. */
    detail: string;
    state: JobState;
    /** Seconds since it started, ticked by the provider. */
    seconds: number;
    /** Rough duration for the progress bar; omitted → indeterminate. */
    expectedSeconds?: number;
    /**
     * Measured progress, 0..1, when the job reports it (a simulation knows how
     * many runs are left). Beats the estimated creep from expectedSeconds.
     */
    progress?: number;
    /** Result / error text, once finished. */
    message: string;
    link?: { href: string; label: string; external?: boolean };
    /** WoW icon of the action (JobSpec.icon); the status sits on it as a dot. */
    icon?: string;
    /** A toast with a key replaces the open one of the same key and can be closed by it (ToastOptions). */
    key?: string;
};

/** Options of a one-off toast: `key` = one toast per key (a newer one replaces it; `clear(key)` closes it). */
export type ToastOptions = { key?: string };

/** How a finished job describes itself in its toast. */
export type JobOutcome = { message: string; link?: BackgroundJob["link"] };

export type JobSpec<T> = {
    label: string;
    detail?: string;
    expectedSeconds?: number;
    /** Defaults to "<label> fertig." */
    describe?: (result: T) => JobOutcome;
    /**
     * Drop the toast the moment the job succeeds, without a "fertig" message —
     * for a load whose result *is* the page (a filter change, a re-fetch). The
     * running toast is still the visible "something is happening"; a failure
     * still reports. Without this every filter click would leave a ✓ behind.
     */
    quiet?: boolean;
    /**
     * Icon of the action, a key of the app's set or a WoW icon name ("simulate"
     * for an evaluation or a simulation). The toast shows it with the status as a
     * dot on its corner; without one the toast shows the dot alone.
     */
    icon?: string;
};

/** What a running job may report about itself while it runs. */
export type JobUpdate = (fields: { detail?: string; progress?: number }) => void;

type JobsApi = {
    /**
     * Run `runner` as a tracked background job. Resolves with its result (or
     * null when it failed — the toast already reported the error), so a caller
     * that is still mounted can refresh its list afterwards. The runner gets
     * an `update` to report progress and a changing detail line into the toast.
     */
    run: <T>(spec: JobSpec<T>, runner: (update: JobUpdate) => Promise<T>) => Promise<T | null>;
    /** One-off feedback without a job behind it (saved, deleted, …); "warn" = done, but with a caveat. */
    notify: (message: string, type?: "ok" | "err" | "warn", opts?: ToastOptions) => void;
    /** Closes the toast of this key, if one is open. */
    clear: (key: string) => void;
};

const JobsContext = createContext<JobsApi | null>(null);

/** How long a finished toast stays before it fades out. */
const KEEP_FINISHED_MS = 7000;

export function useJobs(): JobsApi {
    const api = useContext(JobsContext);
    if (!api) throw new Error("useJobs must be used inside <JobsProvider>");
    return api;
}

/**
 * The result channel for every admin action: `toast("Gespeichert.")` when it
 * worked, `toast(err.message, "err")` when it didn't.
 *
 * Each page used to keep its own `flash` state and render it as a line of text
 * under its heading. That line is invisible from anywhere else on the page — the
 * "Klassen & Specs ergänzen" button sits below a long character table, so its
 * result was reported into empty space and the action looked like it had done
 * nothing at all. A toast is anchored to the viewport instead, so an outcome
 * shows up where the admin actually is.
 *
 * The provider sits above the router, so a toast also survives the navigation an
 * action triggers (creating a raid reports its success on the raid list).
 */
export function useToast(): JobsApi["notify"] {
    return useJobs().notify;
}

export function JobsProvider({ children }: { children: ReactNode }) {
    const [jobs, setJobs] = useState<BackgroundJob[]>([]);
    const nextId = useRef(1);

    const patch = useCallback((id: number, fields: Partial<BackgroundJob>) => {
        setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...fields } : j)));
    }, []);

    const dismiss = useCallback((id: number) => {
        setJobs((list) => list.filter((j) => j.id !== id));
    }, []);

    // One timer for all running jobs — an interval per job would be the same
    // clock N times over.
    const hasRunning = jobs.some((j) => j.state === "running");
    useEffect(() => {
        if (!hasRunning) return undefined;
        const t = setInterval(() => {
            setJobs((list) => list.map((j) => (j.state === "running" ? { ...j, seconds: j.seconds + 1 } : j)));
        }, 1000);
        return () => clearInterval(t);
    }, [hasRunning]);

    const run = useCallback(async <T,>(spec: JobSpec<T>, runner: (update: JobUpdate) => Promise<T>): Promise<T | null> => {
        const id = nextId.current++;
        setJobs((list) => [...list, {
            id,
            label: spec.label,
            detail: spec.detail || "",
            state: "running",
            seconds: 0,
            expectedSeconds: spec.expectedSeconds,
            message: "",
            icon: spec.icon,
        }]);
        const update: JobUpdate = (fields) => patch(id, fields);
        try {
            const result = await runner(update);
            if (spec.quiet) {
                dismiss(id);
                return result;
            }
            const outcome = spec.describe ? spec.describe(result) : { message: translate("jobs.done", { label: spec.label }) };
            patch(id, { state: "done", message: outcome.message, link: outcome.link });
            return result;
        } catch (err) {
            const message = (err as { message?: string })?.message || translate("jobs.failed", { label: spec.label });
            patch(id, { state: "error", message });
            return null;
        }
    }, [patch, dismiss]);

    const notify = useCallback((message: string, type: "ok" | "err" | "warn" = "ok", opts: ToastOptions = {}) => {
        const id = nextId.current++;
        const state: JobState = type === "err" ? "error" : type === "warn" ? "warn" : "done";
        const key = opts.key;
        setJobs((list) => [...(key ? list.filter((j) => j.key !== key) : list), { id, label: "", detail: "", state, seconds: 0, message, key }]);
    }, []);

    const clear = useCallback((key: string) => {
        setJobs((list) => (list.some((j) => j.key === key) ? list.filter((j) => j.key !== key) : list));
    }, []);

    const api = useMemo<JobsApi>(() => ({ run, notify, clear }), [run, notify, clear]);

    return (
        <JobsContext.Provider value={api}>
            {children}
            <JobToasts jobs={jobs} onDismiss={dismiss} />
        </JobsContext.Provider>
    );
}

/** mm:ss for anything past a minute, plain seconds below. */
function formatElapsed(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`;
}

function JobToasts({ jobs, onDismiss }: { jobs: BackgroundJob[]; onDismiss: (id: number) => void }) {
    if (!jobs.length) return null;
    return (
        <div className="toast-wrap">
            {jobs.map((job) => <JobToast key={job.id} job={job} onDismiss={onDismiss} />)}
        </div>
    );
}

// onDismiss is the provider's stable callback and the job id is passed to it
// here, rather than closing over it in the parent's map: a fresh closure per
// render would restart the removal timeout on every tick of a *different*
// running job, and this toast would never actually leave the stack.
function JobToast({ job, onDismiss }: { job: BackgroundJob; onDismiss: (id: number) => void }) {
    const tr = useT();
    const [hiding, setHiding] = useState(false);
    const running = job.state === "running";

    // A running job's toast is permanent — it IS the progress display. Only the
    // finished one times out.
    useEffect(() => {
        if (running) return undefined;
        const t = setTimeout(() => setHiding(true), KEEP_FINISHED_MS);
        return () => clearTimeout(t);
    }, [running]);

    useEffect(() => {
        if (!hiding) return undefined;
        const t = setTimeout(() => onDismiss(job.id), 220);
        return () => clearTimeout(t);
    }, [hiding, job.id, onDismiss]);

    const tone = running ? "toast-run" : job.state === "error" ? "toast-err" : job.state === "warn" ? "toast-warn" : "toast-ok";
    const dot = running ? "run" : job.state === "error" ? "err" : job.state === "warn" ? "warn" : "ok";
    // A measured progress is drawn as it is. Otherwise estimated, never a lie
    // about being finished: it creeps to 95% and waits there until the job
    // actually reports back.
    const measured = typeof job.progress === "number";
    const pct = measured
        ? Math.max(0, Math.min(100, Math.round((job.progress as number) * 100)))
        : job.expectedSeconds
            ? Math.min(95, Math.round((job.seconds / job.expectedSeconds) * 100))
            : 0;
    const determinate = measured || !!job.expectedSeconds;

    return (
        <div className={`toast ${tone}${hiding ? " hide" : ""}`} role="status" aria-live="polite">
            <span className={`toast-ico${job.icon ? "" : " is-bare"}`} aria-hidden="true">
                {job.icon && <WowIcon name={job.icon} size={32} />}
                <span className={`st ${dot}`}>
                    {running ? <i /> : job.state === "error" || job.state === "warn" ? <AlertIcon /> : <CheckIcon />}
                </span>
            </span>
            <div className="toast-body">
                {running
                    ? (
                        <>
                            <div className="toast-title">
                                {job.label}
                                <span className="toast-elapsed">{formatElapsed(job.seconds)}</span>
                            </div>
                            {job.detail && <div className="toast-detail">{job.detail}</div>}
                            <div className={`toast-bar${determinate ? "" : " is-indeterminate"}`}>
                                <i style={determinate ? ({ "--fill": `${pct}%` } as CSSProperties) : undefined} />
                            </div>
                        </>
                    )
                    : (
                        <>
                            <div className="toast-msg">{job.message}</div>
                            {job.link && (
                                <a
                                    className="toast-link" href={job.link.href}
                                    {...(job.link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                                >
                                    {job.link.label}
                                </a>
                            )}
                        </>
                    )}
            </div>
            <IconButton className="toast-x" size="sm" icon={<XIcon />} tip={tr("common.close")} onClick={() => setHiding(true)} />
        </div>
    );
}
