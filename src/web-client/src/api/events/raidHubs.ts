import { get, send } from "../client";
import type { AvailabilityLink } from "./availability";

// ---- Gemeinsame Raid-Zentralen (src/web/apiRoutes/events/raidHubs.js) ----
// A raider's Raid-Zentrale for several raid categories of the active server, posted into
// any channel of that server. The hubs of one category (getAvailabilityPanels) stay as they are.

export type RaidHub = {
    id: string;
    name: string;
    /** The categories chosen when it was made or edited; new categories never join by themselves. */
    categoryIds: string[];
    links: AvailabilityLink[];
    /** Sections switched off (#969); a missing key = on. */
    features: Record<string, boolean>;
    /** Its categories play different game versions: the message has no guild bank. */
    mixedVersions?: boolean;
    /** Empty while it is not posted. */
    channelId: string;
    postedAt: number;
    /** Link to the posted message; empty until the bot has confirmed it. */
    url: string;
};

export type RaidHubList = {
    /** The active server; empty = none picked (then nothing is listed). */
    guildId: string;
    hubs: RaidHub[];
    /** The active server's raid categories to choose from. */
    categories: { id: string; name: string }[];
    maxHubs: number;
    maxCategories: number;
    maxLinks: number;
    featureKeys: string[];
};

export function getRaidHubs(): Promise<RaidHubList> {
    return get("/api/raid-hubs");
}

/** A new hub on the active server; no name = the server's name. */
export function createRaidHub(name: string, categoryIds: string[]): Promise<{ hub: RaidHub }> {
    return send("POST", "/api/raid-hubs", { name, categoryIds });
}

/** Rename a hub and choose its categories; a posted hub is redrawn at once. */
export function updateRaidHub(id: string, name: string, categoryIds: string[]): Promise<{ hub: RaidHub }> {
    return send("PUT", "/api/raid-hubs", { id, name, categoryIds });
}

/** Delete a hub together with its Discord message. */
export function deleteRaidHub(id: string): Promise<{ id: string }> {
    return send("DELETE", "/api/raid-hubs", { id });
}

/** Post a hub (or move it: the old message goes). */
export function postRaidHub(id: string, channelId: string): Promise<{ hub: RaidHub }> {
    return send("POST", "/api/raid-hub/panel", { id, channelId });
}

/** Take a hub's message down; the hub stays. */
export function removeRaidHubPanel(id: string): Promise<{ hub: RaidHub }> {
    return send("DELETE", "/api/raid-hub/panel", { id });
}

export function saveRaidHubLinks(id: string, links: AvailabilityLink[]): Promise<{ hub: RaidHub }> {
    return send("PUT", "/api/raid-hub/links", { id, links });
}

export function saveRaidHubFeatures(id: string, features: Record<string, boolean>): Promise<{ hub: RaidHub }> {
    return send("PUT", "/api/raid-hub/features", { id, features });
}
