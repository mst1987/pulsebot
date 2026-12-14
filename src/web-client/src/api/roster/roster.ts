import { get, send } from "../client";
import type { Category } from "../discord/channels";
import type { CharLootPreview } from "../loot/history";
import type { VermerkShortMap } from "./vermerke";
import type { LeadersView } from "./leaders";

// Manual raider->character-per-category assignments (see raiderCharactersStore.js
// on the backend). Used to enrich the Raid-Detail attendance tab's "missing" list
// with the character a raider actually plays for that raid category.
export type RaiderCharactersData = {
    members: { id: string; displayName: string }[];
    membersError: string | null;
    roleIds: string[];
    assignments: Record<string, string>;
    knownCharacters: string[];
};

export function getRaiderCharacters(categoryId: string): Promise<RaiderCharactersData> {
    return get<RaiderCharactersData>(`/api/raider-characters?category=${encodeURIComponent(categoryId)}`);
}

export function saveRaiderCharacters(
    categoryId: string,
    assignments: Record<string, string>,
): Promise<{ assignments: Record<string, string> }> {
    return send("POST", "/api/raider-characters", { categoryId, assignments });
}

// ===== Roster (all characters per raid category) =====
// Assembled server-side by src/web/roster.js from the manual per-category
// assignments plus the imported loot; gear issues come from the newest CLA
// evaluation that contains the character (src/web/charGearIssues.js). Colours,
// icons and links are computed server-side, same rule as AnnotatedCharacter.

// One gear finding from a CLA evaluation ("kein Item", "keine Verzauberung",
// "leerer Sockel", …) — mirrors utils/logcheck/gear/gearIssues.js's issue objects.
// High findings come first (see charGearIssues.js), so a capped list always
// leads with what actually costs the raid something.
export type GearIssue = {
    kind: string;
    label: string;
    severity: "high" | "medium";
    itemId: string;
    itemName: string;
    /** "Kopf", "Ring 1", … — empty when the report carried no usable slot. */
    slotName: string;
    /** Paperdoll slot key ("HEAD", "FINGER_1", …) the finding belongs to; "" without a slot. */
    slotKey?: string;
    iconUrl: string;
};

// The newest evaluation a character appears in, plus its findings for them.
// `reportRefId` addresses the locally stored report (/r/<id>), `reportUrl` the
// Warcraft-Logs report it was built from.
export type CharGearReport = {
    character: string;
    className: string;
    issues: GearIssue[];
    issueCount: number;
    reportRefId: string;
    reportId: string;
    reportUrl: string;
    reportTitle: string;
    zone: string;
    generatedAt: number;
};

export type RosterChar = {
    key: string;
    character: string;
    realm: string;
    categoryIds: string[];
    /** Has a manual raider->character assignment (vs. only known from loot). */
    assigned: boolean;
    raiderIds: string[];
    lootCount: number;
    items: CharLootPreview[];
    className: string;
    spec: string;
    source: string;
    classColor: string;
    iconUrl: string;
    armoryUrl: string;
    wclUrl: string;
    gear: CharGearReport | null;
    /** The newest log's role, else the spec's; "" when unknown (web/rosterAttendance.js). */
    role: RosterRole;
    /** Per category id: attendance over its last raid nights. */
    attendance: Record<string, RosterAttendance>;
};

export type RosterRole = "tank" | "healer" | "dps" | "";

/**
 * How one raid night went (#677, services/characters/rosterAttendance.js): "present" and "bench" count for the
 * quota, the four others are missed. The server sends the code; the client words it (lib/roster/attendanceStatus.ts).
 */
/** "tentative": a "maybe" the setup left out - shown, but neither attended nor missed (not in `total`). */
/** "leftEarly" (#990): left before the end - set by the orga only (confirming the log's suggestion or by hand), counts as present. */
export type AttendanceStatus = "present" | "leftEarly" | "bench" | "vacation" | "absence" | "noSignup" | "noShow" | "tentative";

/** A night the orga set by hand (attendanceOverridesStore): the status, the free-text reason, who and when (ms). */
export type AttendanceOverride = { status: AttendanceStatus; reason: string; by: string; byName: string; at: number };

/**
 * startTime: unix seconds, like every other event startTime — multiply by 1000 before formatting. `detail` says why
 * ("inLog", "signed", "benchSetup", "notInLog", "override" …), `reason` the same in the server's German words (the bot's).
 */
export type RosterNight = {
    eventId: string; title: string; startTime: number; attended: boolean; reason: string;
    status?: AttendanceStatus; detail?: string; override?: AttendanceOverride;
    /** Only in the orga's answers (#990): the log suggests the raider left early - the orga confirms or dismisses it. */
    suggestion?: AttendanceSuggestion;
    /** Only in the orga's answers (Dec 2026): signed up but missing from the log - counts as bench until the orga decides. */
    pending?: "notInLog";
};

/** The log's suggestion for a night (#990): missed the last `missedKills` kills (the bosses, in kill order) with no other character in the raid. */
export type AttendanceSuggestion = { kind: "leftEarly"; missedKills: number; bosses: string[] };

export type RosterAttendance = {
    attended: number;
    total: number;
    /** null when no night could be counted. */
    pct: number | null;
    missed: Omit<RosterNight, "attended">[];
    /** The nights that count (status present or bench), newest first — the roster's answer (its tooltip lists them under "Dabei" and "Bench"). */
    present?: Omit<RosterNight, "attended" | "reason">[];
    /** Night by night — only in the character page's answer. */
    raids?: RosterNight[];
};

/** What a category's group head says: counted nights, its raids, the newest raid's boss icon. */
export type RosterCategoryInfo = { raids: number; contents: string[]; icon: string };

/** One segment of the roster's class distribution — see web/rosterStats.js. */
export type RosterClassShare = { className: string; classColor: string; count: number };

/**
 * The header band's numbers, folded server-side over the same rows the table
 * below renders. They describe the *whole* roster: the filter bar underneath
 * narrows the table, not the headline.
 */
export type RosterStats = {
    total: number;
    assigned: number;
    fromLootOnly: number;
    categories: number;
    uncategorized: number;
    loot: number;
    evaluated: number;
    withIssues: number;
    clean: number;
    issues: number;
    highIssues: number;
    /** Mean attendance share in percent; null when no character had a counted night. */
    avgAttendance: number | null;
    attendanceCounted: number;
    classes: RosterClassShare[];
};

/** Why and since when a character is off the roster (web/rosterHiddenStore.js). */
export type RosterHiddenNote = { character: string; reason: string; at: number; by: string };

export type RosterData = {
    chars: RosterChar[];
    /** Taken off the roster — the page's "Ausgeblendet" tab, not part of `stats`. */
    hiddenChars: (RosterChar & { hidden: RosterHiddenNote })[];
    categories: Category[];
    categoryInfo: Record<string, RosterCategoryInfo>;
    stats: RosterStats;
    activeGuildId: string;
    /** The game version shown (#543): "" = all; the default is the main version. */
    version?: string;
    mainVersion?: string;
    /** Every version with characters plus the main version — the page's filter. */
    versions?: RosterVersion[];
};

export type RosterVersion = { id: string; label: string; short: string; count: number };

/** The roster of one game version (#543): "" = the main version; never every version at once (#741). */
export function getRoster(version = ""): Promise<RosterData> {
    return get<RosterData>(`/api/roster${version ? `?version=${encodeURIComponent(version)}` : ""}`);
}

/**
 * Take a character off the roster, or put it back.
 *
 * Deletes nothing — the loot history, the evaluations and the character page
 * stay whole; the roster simply stops listing them.
 */
export function setRosterHidden(
    character: string,
    hidden: boolean,
    reason = "",
): Promise<{ character: string; hidden: boolean }> {
    return send("POST", "/api/roster/hide", { character, hide: hidden, reason });
}

/** A spec whose BiS list carries an item — see lootCouncil.js's bisSpecsView(). */
export type RosterBisSpec = { specKey: string; label: string; iconUrl: string; classColor: string; role: string; tier: string; alsoFor: string[] };

export type RosterItemFacts = { itemId: number; contentId: string; content: string; boss: string; tier: string; bisSpecs: RosterBisSpec[] };

export type RosterCharData = {
    character: string;
    role: RosterRole;
    categories: (RosterCategoryInfo & { id: string; name: string })[];
    attendance: Record<string, RosterAttendance>;
    /** false: the attendance and categories are the orga's (or the player's own) - they come back empty (epic #723). */
    attendanceVisible?: boolean;
    items: Record<string, RosterItemFacts>;
};

/** The character page's roster facts: role, attendance night by night, drop source and BiS per worn item. */
export function getRosterChar(name: string, itemIds: number[] = [], version = ""): Promise<RosterCharData> {
    const items = itemIds.length ? `&items=${itemIds.join(",")}` : "";
    const ver = version ? `&version=${encodeURIComponent(version)}` : "";
    return get<RosterCharData>(`/api/roster/char?name=${encodeURIComponent(name)}${items}${ver}`);
}

// ===== Raid rosters per category (#654, read only) =====
// Built server-side by src/web/roster/rosterView.js from rosterStore.js: names,
// characters (class, spec, colour, icon), roles and attendance come from the
// server and are never recomputed here.

/** A member's status in a roster (rosterStore STATUSES). */
export type RosterStatus = "core" | "trial" | "bench" | "pause";

/** A Discord role as the roster pages show it; `name` "" when Discord does not list it (bot offline). */
export type RosterDiscordRole = { id: string; name: string; color: string };

/** What a roster card and a roster's head share. */
export type RosterHead = {
    id: string;
    name: string;
    categoryId: string | null;
    categoryName: string;
    versionId: string;
    versionLabel: string;
    /** The raids the category ran lately (short names), from its logs or event titles. */
    contents: string[];
    /** Counted raid nights of the category. */
    raids: number;
    icon: string;
    mainRole: RosterDiscordRole | null;
    /** The extra role of status trial; null when the roster has none. */
    trialRole: RosterDiscordRole | null;
    discordRoles: (RosterDiscordRole | null)[];
    slots: { total: number; tank: number; healer: number; bench: number };
    allowMultipleChars: boolean;
    source: "manual" | "kader" | "migration";
    /** The Kader of the Kaderplaner linked to the roster (1:1), null for none. */
    kaderId: string | null;
    /** Detail only: the linked Kader's id and name ("" when it is gone). */
    kader?: { id: string; name: string } | null;
    counts: Record<RosterStatus, number>;
    members: number;
    /** Core and trial members: the ones that take a place. */
    places: number;
    /** Roles of the members that take a place, by their first character. */
    roleCounts: { tank: number; healer: number; dps: number; unknown: number };
    /** Mean attendance in percent over everybody but paused members; null without a counted night. */
    attendance: number | null;
    attendanceCounted: number;
    /** `withoutRole` null when the Discord member list is not available. */
    todo: { withoutRole: number | null; withoutChar: number; trial: number };
    /** Overview cards only (#658): trial members whose end lies within 7 days or has passed, earliest first. */
    trialEnding?: { userId: string; displayName: string; trialUntil: string; overdue: boolean }[];
    /** Overview cards: the caller is the orga of this roster; false = no attendance, no open-work badges (epic #723). */
    isOrga?: boolean;
    /**
     * Closed (#739): its category switched to another game version - read only under its version, no Discord role
     * sync, no new members; a full admin may still delete it. `closedReason` "version_switch" (later more).
     */
    closed?: boolean;
    closedAt?: string | null;
    closedReason?: string;
};

export type RosterOverview = {
    rosters: RosterHead[];
    categoriesWithoutRoster: { id: string; name: string; versionId: string; versionLabel: string }[];
    /** Full admins create rosters (#657). */
    canCreate: boolean;
    /** The caller is orga in general (full admin or orga role): the all-characters list is theirs. */
    isOrga?: boolean;
};

/** Where a member's spec comes from (services/roster/memberSpec.js): the orga, the last signup, the logs, the profile, the linked Kader's plan, the class alone. */
export type RosterSpecSource = "override" | "signup" | "logs" | "profile" | "kader" | "class" | "";

/** A member's first character as the chain resolved it; `reason` says why spec or class is missing. */
export type RosterResolvedSpec = {
    className: string;
    spec: string;
    specLabel: string;
    specIcon: string;
    role: RosterRole;
    source: RosterSpecSource;
    reason: "" | "no_char" | "no_class" | "no_spec";
    /** The orga's stored choice ("" = automatisch), also when it does not fit the class. */
    override: string;
    /** What the chain finds without the orga's choice. */
    auto: { className: string; spec: string; specLabel: string; specIcon: string; source: RosterSpecSource };
};

/** A spec the drawer's picker offers (the specs of the first character's class). */
export type RosterSpecChoice = { key: string; id: string; label: string; labelEn: string; icon: string; role: string };

/** A roster character, resolved by the server (profile of the roster's version, else the character cache). */
export type RosterMemberChar = {
    key: string;
    name: string;
    className: string;
    classColor: string;
    /** The spec key ("Warrior-Protection") or, from the cache, a spec name. */
    spec: string;
    specId: string;
    specLabel: string;
    /** A WoW icon name; "" when only `iconUrl` is known. */
    specIcon: string;
    iconUrl: string;
    role: RosterRole;
};

/** What the linked Kader plans for a member without a character: class and spec, no character. */
export type RosterPlanned = Pick<RosterMemberChar, "className" | "classColor" | "spec" | "specId" | "specLabel" | "specIcon">;

export type RosterMember = {
    userId: string;
    displayName: string;
    avatarUrl: string;
    /** null when the Discord member list is not available. */
    onServer: boolean | null;
    status: RosterStatus;
    /** ISO time of the last status change. */
    since: string;
    trialUntil: string | null;
    chars: RosterMemberChar[];
    /** Only without a character, when the linked Kader names a class. */
    planned?: RosterPlanned;
    role: RosterRole;
    /** Class, spec and role of the first character and where they come from (the Komposition counts the same). */
    resolved?: RosterResolvedSpec;
    /** The specs of the first character's class — only for a manager (the drawer's "Spec in diesem Roster"). */
    specChoices?: RosterSpecChoice[];
    /** Holds one of the roster's Discord roles; null when unknown (no list or no role set). */
    hasRole: boolean | null;
    /** The roster's roles (main, others, trial) this person holds; null when the member list is unavailable. */
    heldRoles: string[] | null;
    /** The orga's note — only for a caller who may manage the roster. */
    note?: string;
    /** Further profile characters of the roster's version, not assigned here — only for a manager. */
    otherChars?: RosterMemberChar[];
    /** Per person over the category's window; null without category or without characters. */
    attendance: (RosterAttendance & { link?: "manual" | "auto" }) | null;
};

export type RosterDetail = {
    roster: RosterHead;
    members: RosterMember[];
    /** The category's attendance window (raids); null without category. */
    window: number | null;
    /** The counted nights of the category, newest first — the attendance tab's columns (#677). */
    nights?: { eventId: string; title: string; startTime: number }[];
    /** The caller may set a night by hand (roster managers, admins, raids write). */
    canEditAttendance?: boolean;
    membersKnown: boolean;
    /** The caller is the roster's orga (admin, orga role, manager); false = the Komposition's slice only (epic #723). */
    isOrga?: boolean;
    /** Vermerke (#981): the short form by user id - only for a caller past maySeeShort, never a raider's view. */
    vermerke?: VermerkShortMap;
    /** Leader flags (#1034) of the roster version: the crown beside a name, the chips in the drawer. */
    leaders?: LeadersView;
    canManage: boolean;
    isAdmin: boolean;
    /** What the settings dialog starts from; null for a caller who may not manage the roster. */
    settings: RosterSettings | null;
};

/** The stored settings of a roster a head does not carry (GET /api/rosters/roster, managers and admins). */
export type RosterSettings = {
    categoryId: string | null;
    versionId: string;
    roleIds: string[];
    trialRoleId: string | null;
    managers: { roleIds: string[]; userIds: string[]; users: { userId: string; displayName: string }[] };
    signupOnly: boolean;
    /** The raids of this category are visible to every raider (epic #723). */
    publicRaids?: boolean;
    allowMultipleChars: boolean;
    slots: RosterHead["slots"];
    /** The linked Kader of the Kaderplaner, null for none. */
    kaderId: string | null;
    /** What the roster runs on (#676; with a category the category's system) and where that came from. */
    lootSystem?: string;
    lootSystemSource?: "category" | "addon" | "default" | "roster";
    /** Its Loot-Council profile, "" = the default. */
    lootProfileId?: string;
};

/** Every roster of the active server as a card. */
/** `version`: the menu's content version (#741) — its rosters only; "" = the main version. */
export function getRosters(version = ""): Promise<RosterOverview> {
    return get<RosterOverview>(`/api/rosters${version ? `?version=${encodeURIComponent(version)}` : ""}`);
}

/** One roster with its members. */
export function getRosterDetail(id: string): Promise<RosterDetail> {
    return get<RosterDetail>(`/api/rosters/roster?id=${encodeURIComponent(id)}`);
}

/**
 * Set one raid night of one Discord account by hand (#677, POST /api/attendance/override); `status: null` = back to
 * automatic. A refusal arrives as { code } (not_manager, invalid_status, reason_too_long, not_found).
 * `dismiss: "leftEarly"` with status "present" dismisses the log's suggestion (#990; the server sets its fixed reason).
 */
export function setAttendanceOverride(input: { eventId: string; userId: string; status: AttendanceStatus | null; reason?: string; dismiss?: "leftEarly" }): Promise<{
    eventId: string; userId: string; override: AttendanceOverride | null;
}> {
    return send("POST", "/api/attendance/override", input);
}
