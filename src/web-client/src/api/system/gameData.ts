// "Spieldaten" (docs/game-data-watch.md): the daily check of the game data
// sources (Blizzard hotfixes, wowsims, Wowhead BiS, open data PRs) against what
// the bot ships. Full admins only, like the other system routes.
import { get, send, type ApiError } from "../client";

export type GameDataSourceId = "forever-hotfixes" | "classic-hotfixes" | "wowsims" | "wowhead-bis" | "data-prs";
export type GameDataStatus = "ok" | "changed" | "error" | "unchecked";
export type GameDataArea = "raidplan" | "raidprep" | "gearfinder" | "enchants" | "phase" | "logcheck" | "tbc" | "other";

export type GameDataSource = {
    /** One of GameDataSourceId; an id the client does not know is shown as it is. */
    id: string;
    status: GameDataStatus;
    /** A short line from the job ("2 neue Abschnitte", the error). */
    detail: string;
    url: string;
};

/** The raid-plan lines of one item counted per instance and boss; boss "" = under the instance itself. */
export type GameDataRaidGroup = { raid: string; count: number; bosses: { boss: string; count: number }[] };

export type GameDataItem = {
    source: string;
    /** The hotfix day, "YYYY-MM-DD". */
    date: string;
    title: string;
    url: string;
    /** Feed entries only (the TBC blue tracker): the teaser below the title. */
    description?: string;
    /**
     * The lines that touch our data, by area; a line may stand in several areas.
     * A hotfix line reads "<Instance> – <Boss>: <text>" (or "<Category>: <text>");
     * a feed line "<title> – <description>". Only raidplan carries `groups`.
     */
    areas: { area: string; lines: string[]; groups?: GameDataRaidGroup[] }[];
    /** Lines without a match to our data: only counted. */
    otherCount: number;
};

/** Per source the last day the data routine worked in, "YYYY-MM-DD". */
export type GameDataProcessed = Record<string, string>;

export type GameDataReport = {
    /** "gd-" plus the UTC time of the run, "gd-YYYYMMDDhhmmss". */
    id: string;
    /** ISO time of the run. */
    at: string;
    trigger: "schedule" | "manual";
    /** Nothing new and no source failed. */
    quiet: boolean;
    /** true = reached Discord, null = no channel set, false = the post failed. */
    posted?: boolean | null;
    sources: GameDataSource[];
    items: GameDataItem[];
    versions: { source: string; ours: string; latest: string; url: string }[];
    openPrs: { number: number; title: string; url: string }[];
    processedThrough?: GameDataProcessed;
};

export type GameDataView = {
    /** ISO time (or epoch ms) of the last run, null = never ran. */
    lastRun: string | number | null;
    /** The next scheduled run, null = no schedule (the dev instance). */
    nextRun: string | number | null;
    /** The Discord channel the daily report goes to, null = web only. */
    channelId: string | null;
    /** The schedule in words, "07:00 Europe/Berlin". */
    schedule: string;
    /** The routine's state as deployed now (it may be newer than the newest report's). */
    processedThrough?: GameDataProcessed;
    /** Newest first, at most 30. */
    reports: GameDataReport[];
};

export function getGameData(): Promise<GameDataView> {
    return get<GameDataView>("/api/system/game-data");
}

/** The answer of "Jetzt prüfen": the new view, or `busy` when a run is already going (409). */
export type GameDataRunResult = { busy: false; view: GameDataView } | { busy: true };

/** The error code of the 409 while a run is already going. */
export const GAME_DATA_BUSY = "busy";

/**
 * Starts a run now (it also posts to Discord). The 409 `busy` is a state the
 * page shows in words, not an error; every other error is thrown as it came.
 */
export async function runGameData(): Promise<GameDataRunResult> {
    try {
        const view = await send<GameDataView>("POST", "/api/system/game-data/run", {});
        return { busy: false, view };
    } catch (err) {
        if ((err as ApiError | null)?.code === GAME_DATA_BUSY) return { busy: true };
        throw err;
    }
}

/** Sets the channel of the daily report; null = web only. Answers like GET. */
export function saveGameDataChannel(channelId: string | null): Promise<GameDataView> {
    return send<GameDataView>("PUT", "/api/system/game-data/settings", { channelId });
}
