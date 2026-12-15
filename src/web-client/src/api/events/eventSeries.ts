import { get, send } from "../client";
import type { ChannelNaming } from "../discord/channels";
import type { EventSource } from "./raidDetail";

// ---- Wiederkehrende Events (#289) ----

/** A series as stored and as the modal edits it; weekdays 1 = Mo … 7 = So. */
export type EventSeriesInput = {
    /** "" = a further series of the category. */
    id: string;
    categoryId: string;
    /** Who leads the raids of the series. */
    leaderId: string;
    enabled: boolean;
    weekdays: number[];
    time: string;
    raidTemplateId: string;
    daysBefore: number;
    title: string;
    skipDates: string[];
};

export type EventSeries = EventSeriesInput & {
    guildId: string;
    updatedAt: number;
    updatedBy: string;
    updatedByName: string;
};

export type SeriesDateState =
    | "planned" | "due" | "creating" | "interrupted" | "created" | "existing" | "cancelled" | "deleted" | "failed" | "skipped" | "off";

/** One coming date of a series and what happens to it. */
export type SeriesDate = {
    date: string;
    startTime: number;
    createAt: number;
    skipped: boolean;
    state: SeriesDateState;
    eventId: string;
    /** The channel it got (created / existing). */
    channelName: string;
    /** The channel it would get, with where the name comes from (not yet created). */
    previewName?: string;
    naming?: ChannelNaming;
    error: string;
    at: number;
    attempts: number;
    willRetry: boolean;
    messageError?: string;
};

/** `art`: the raid picture of its leading instance (an own upload, else Blizzard's zone art), "" without one. */
export type SeriesTemplate = { id: string; name: string; instanceIds: string[]; size: number | null; isDefault?: boolean; art?: string };

/** A stored series with its next dates. */
export type SeriesEntry = EventSeries & {
    /** Its own template, else the category's default. */
    template: SeriesTemplate | null;
    summary: string;
    upcoming: SeriesDate[];
    lastCreated: { date: string; at: number; channelName: string; eventId: string } | null;
};

export type SeriesCategory = {
    id: string;
    name: string;
    source: EventSource;
    /** #744: the category is deactivated (Einstellungen → Kategorien) — its series rest until it is active again. */
    inactive?: boolean;
    /** The category's default template. */
    template: SeriesTemplate | null;
    /** Its series: several raid leaders may each have their own. */
    series: SeriesEntry[];
};

export type EventSeriesData = {
    categories: SeriesCategory[];
    templates: SeriesTemplate[];
    /** Who may be picked as a leader; the caller first. */
    leaders: { id: string; name: string }[];
    lastRun: { at: number; created: number; failed: number; existing: number; ignored: number; error: string | null } | null;
    canWrite: boolean;
    /** "Jetzt prüfen" (every series at once): the global orga's - not the orga of a category's (#728) */
    canRunAll?: boolean;
    /** The rows the caller may write (#728): null/absent = every row shown (with `canWrite`). */
    writableCategoryIds?: string[] | null;
    limits: { minDaysBefore: number; maxDaysBefore: number };
};

export type SeriesPreview = {
    error: string;
    summary: string;
    upcoming: SeriesDate[];
    template: SeriesTemplate | null;
};

/** `version`: the menu's content version (#741) — the series of its categories; "" = the main version. */
export function getEventSeries(version = ""): Promise<EventSeriesData> {
    return get<EventSeriesData>(`/api/raids/series${version ? `?version=${encodeURIComponent(version)}` : ""}`);
}

export function previewEventSeries(query: string): Promise<SeriesPreview> {
    return get<SeriesPreview>(`/api/raids/series/preview?${query}`);
}

export function saveEventSeries(input: EventSeriesInput): Promise<{ series: EventSeries; message: string }> {
    return send("PUT", "/api/raids/series", input);
}

export function deleteEventSeries(categoryId: string, id: string): Promise<{ id: string; categoryId: string; message: string }> {
    return send("DELETE", "/api/raids/series", { categoryId, id });
}

/** Sweep now: every series, or one whose failed date is tried again. */
export function runEventSeries(retry?: { categoryId: string; id: string; retryDate: string }): Promise<{ created: number; failed: number; message: string }> {
    return send("POST", "/api/raids/series/run", retry || {});
}
