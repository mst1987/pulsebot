import { get, send } from "../client";

// Vermerke (docs/vermerke.md, #980): notes the orga keeps on Discord accounts.
// The contract is the header of src/web/apiRoutes/roster/vermerke.js; everything works
// on the caller's active server. Area "vermerke": read = list and notes,
// write = add, change, archive, hide.

export type NoteLevel = "hint" | "warning" | "shadowban";
export type NoteReason = "left_early" | "no_show" | "late_signoff" | "left_server" | "behavior" | "loot" | "other";

export const NOTE_LEVELS: NoteLevel[] = ["hint", "warning", "shadowban"];
export const NOTE_REASONS: NoteReason[] = ["late_signoff", "no_show", "left_early", "left_server", "behavior", "loot", "other"];
/** Notes per person and server, the archive included (the store's MAX_ENTRIES). */
export const MAX_NOTES = 50;
/** Characters of a note's text (the store's MAX_TEXT). */
export const MAX_NOTE_TEXT = 1000;

/**
 * The short form beside a name where the orga plans (#981): the highest active level and the
 * reasons with their counts, no text. Only in answers for a caller past maySeeShort - a raider's
 * view never carries it (src/services/vermerke/vermerkeAccess.js).
 */
export type VermerkShort = { level: NoteLevel; reasons: Partial<Record<NoteReason, number>> };
/** The short forms of the persons on a page, by Discord user id; persons without one are absent. */
export type VermerkShortMap = Record<string, VermerkShort>;

/** One counting note with its text, as the setup editor gets it (area "vermerke" only). */
export type VermerkNote = {
    id: string;
    level: NoteLevel;
    reason: NoteReason;
    text: string;
    at: number;
    byName: string;
    expiresAt: number | null;
    /** the linked server a shared note comes from */
    originName?: string;
};
/** The counting notes by Discord user id, the weightiest first; persons without one are absent. */
export type VermerkNotesMap = Record<string, VermerkNote[]>;

/** One person of the list: the reasons with their counts, the text of the entry that weighs most. */
export type VermerkPerson = {
    userId: string;
    name: string;
    /** the Discord picture, "" while the bot does not know it */
    avatarUrl?: string;
    /** the highest active level, null when nothing counts any more (archive) */
    level: NoteLevel | null;
    reasons: Partial<Record<NoteReason, number>>;
    activeCount: number;
    totalCount: number;
    lastAt: number;
    lastByName: string;
    /** what is written in the entry that sets the level (archive: in the newest) */
    text?: string;
    /** when the entry that sets the level expires, null = never */
    expiresAt?: number | null;
    /** active entries that come shared from a linked server */
    sharedCount: number;
    /** no longer on the server; null without a member list */
    left: boolean | null;
};

export type VermerkHistory = { by: string; byName: string; at: number; action: "create" | "update" | "archive" | "restore"; changes?: string[] };

export type VermerkEntry = {
    id: string;
    level: NoteLevel;
    reason: NoteReason;
    text: string;
    eventIds: string[];
    expiresAt: number | null;
    shared: boolean;
    by: string;
    byName: string;
    at: number;
    archived?: boolean;
    archivedAt?: number;
    archivedBy?: string;
    history: VermerkHistory[];
    /** written on the active server (else: shared from a linked server, read only) */
    own: boolean;
    originGuildId: string;
    originName?: string;
    /** a shared entry of a linked server this server hid for itself */
    hidden: boolean;
    active: boolean;
};

export type VermerkPersonDetail = {
    userId: string;
    name: string;
    avatarUrl?: string;
    level: NoteLevel | null;
    /** false: no link shares Vermerke with this server, so its shared entries reach nobody yet */
    hasSharingServers?: boolean;
    entries: VermerkEntry[];
};

export type VermerkFields = {
    level: NoteLevel;
    reason: NoteReason;
    text: string;
    eventIds: string[];
    expiresAt: number | null;
    shared: boolean;
};

export type PersonHit = { userId: string; name: string; gone: boolean | null };
export type RecentRaid = { eventId: string; title: string; startTime: number; signed: boolean };

export type VermerkList = {
    guildId: string;
    guildName: string;
    /** false: no link shares Vermerke with this server, so its shared entries reach nobody yet */
    hasSharingServers?: boolean;
    people: VermerkPerson[];
};

export function getVermerke(): Promise<VermerkList> {
    return get("/api/vermerke");
}

export function getVermerkPerson(userId: string): Promise<VermerkPersonDetail> {
    return get(`/api/vermerke/person?userId=${encodeURIComponent(userId)}`);
}

// Every change names the server its page was loaded for (`guildId` of the list): after a server
// switch in another tab the API answers 409 `server_switched` instead of writing on the wrong one.

export function createVermerk(guildId: string, userId: string, name: string, fields: VermerkFields): Promise<{ entry: VermerkEntry }> {
    return send("POST", "/api/vermerke", { userId, name, ...fields, serverSettingsGuildId: guildId });
}

export function updateVermerk(guildId: string, userId: string, id: string, fields: Partial<VermerkFields>): Promise<{ entry: VermerkEntry }> {
    return send("POST", "/api/vermerke/update", { userId, id, ...fields, serverSettingsGuildId: guildId });
}

export function archiveVermerk(guildId: string, userId: string, id: string, archived = true): Promise<{ entry: VermerkEntry }> {
    return send("POST", "/api/vermerke/archive", { userId, id, archived, serverSettingsGuildId: guildId });
}

/** Hides (or shows again) a shared entry of a linked server on the active one. */
export function hideVermerk(guildId: string, id: string, hidden = true): Promise<{ id: string; hidden: boolean }> {
    return send("POST", "/api/vermerke/hide", { id, hidden, serverSettingsGuildId: guildId });
}

export function searchVermerkPeople(query: string): Promise<{ results: PersonHit[] }> {
    return get(`/api/vermerke/people?q=${encodeURIComponent(query)}`);
}

export function getVermerkRaids(userId: string): Promise<{ raids: RecentRaid[] }> {
    return get(`/api/vermerke/raids?userId=${encodeURIComponent(userId)}`);
}

// ---- Hinweise aus den Daten (#982) ----

export type SignalKind = "late_signoff" | "signoff_after_setup" | "no_show" | "left_early" | "left_server";
export type VermerkSignal = {
    userId: string;
    name: string;
    avatarUrl?: string;
    kind: SignalKind;
    count: number;
    windowDays: number;
    events: { eventId: string; title: string; startTime: number }[];
    lastAt: number;
};

/** The thresholds of the hints (#993): from when a hint shows, per server. */
export type SignalThresholdKey = "windowDays" | "signoffAfterSetup" | "lateSignoff" | "lateHours" | "noShow" | "leftEarly" | "leftEarlyBosses" | "leftServer";
/**
 * The order of the settings dialog: the window first, then one line per hint. "leftEarlyBosses" (#990)
 * is no threshold of a hint but how many of the last kills the log must miss for its suggestion.
 */
export const SIGNAL_THRESHOLD_KEYS: SignalThresholdKey[] = ["windowDays", "lateHours", "lateSignoff", "signoffAfterSetup", "noShow", "leftEarly", "leftEarlyBosses", "leftServer"];
export type SignalThresholds = Record<SignalThresholdKey, number>;
export type SignalSettings = {
    guildId: string;
    /** the values that count (own or default) */
    thresholds: SignalThresholds;
    /** only the values this server set itself */
    own: Partial<SignalThresholds>;
    defaults: SignalThresholds;
    /** key -> [min, max] */
    limits: Record<SignalThresholdKey, [number, number]>;
    /** the hint to the orga when somebody with a Vermerk signs up (#983); off by default */
    orgaNotice?: OrgaNotice;
    orgaNoticeLevels?: OrgaNoticeLevel[];
};
/** From which level the orga gets a hint at a signup: warning or shadowban, or shadowban only. */
export type OrgaNoticeLevel = "warning" | "shadowban";
export type OrgaNotice = { enabled: boolean; level: OrgaNoticeLevel };
export type SignalList = { signals: VermerkSignal[]; thresholds: SignalThresholds | null };

/**
 * The hints from the data. The section is optional: a server without the
 * route yet (404) or any other failure reads as null (no section), never as an error.
 */
export async function getVermerkSignals(): Promise<SignalList | null> {
    try {
        const res = await get<{ signals?: VermerkSignal[]; thresholds?: SignalThresholds }>("/api/vermerke/signals");
        if (!res || !Array.isArray(res.signals)) return null;
        return { signals: res.signals, thresholds: res.thresholds || null };
    } catch {
        return null;
    }
}

export function getSignalSettings(): Promise<SignalSettings> {
    return get("/api/vermerke/signals/settings");
}

/** Saves the server's own thresholds (null or a key left out = back to the default) and, when given, the orga's hint at signup. */
export function saveSignalSettings(thresholds: Partial<Record<SignalThresholdKey, number | null>>, serverSettingsGuildId: string, orgaNotice?: OrgaNotice): Promise<SignalSettings> {
    return send("POST", "/api/vermerke/signals/settings", orgaNotice ? { thresholds, orgaNotice, serverSettingsGuildId } : { thresholds, serverSettingsGuildId });
}

export function ignoreVermerkSignal(userId: string, kind: SignalKind): Promise<unknown> {
    return send("POST", "/api/vermerke/signals/ignore", { userId, kind });
}

/** The note reason a hint stands for ("Abmeldung nach Setzung" is a late signoff). */
export function reasonOfSignal(kind: SignalKind): NoteReason {
    if (kind === "signoff_after_setup") return "late_signoff";
    return kind;
}
