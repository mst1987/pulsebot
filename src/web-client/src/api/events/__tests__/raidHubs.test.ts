// The shared Raid-Zentralen API: which request each call sends. The transport (api/client) is mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../client";
import {
    createRaidHub, deleteRaidHub, getRaidHubs, postRaidHub, removeRaidHubPanel, saveRaidHubFeatures, saveRaidHubLinks, updateRaidHub,
} from "../raidHubs";

vi.mock("../../client", async (orig) => ({ ...(await orig<typeof import("../../client")>()), get: vi.fn(), send: vi.fn() }));

beforeEach(() => {
    vi.mocked(client.get).mockReset().mockResolvedValue({} as never);
    vi.mocked(client.send).mockReset().mockResolvedValue({} as never);
});

describe("raidHubs api", () => {
    it("lists, creates, edits and deletes the hubs", async () => {
        await getRaidHubs();
        expect(client.get).toHaveBeenLastCalledWith("/api/raid-hubs");
        await createRaidHub("PuGs", ["c1", "c2"]);
        expect(client.send).toHaveBeenLastCalledWith("POST", "/api/raid-hubs", { name: "PuGs", categoryIds: ["c1", "c2"] });
        await updateRaidHub("h1", "", ["c2"]);
        expect(client.send).toHaveBeenLastCalledWith("PUT", "/api/raid-hubs", { id: "h1", name: "", categoryIds: ["c2"] });
        await deleteRaidHub("h1");
        expect(client.send).toHaveBeenLastCalledWith("DELETE", "/api/raid-hubs", { id: "h1" });
    });

    it("posts and takes down the message, saves links and sections", async () => {
        await postRaidHub("h1", "ch1");
        expect(client.send).toHaveBeenLastCalledWith("POST", "/api/raid-hub/panel", { id: "h1", channelId: "ch1" });
        await removeRaidHubPanel("h1");
        expect(client.send).toHaveBeenLastCalledWith("DELETE", "/api/raid-hub/panel", { id: "h1" });
        await saveRaidHubLinks("h1", [{ label: "WCL", url: "https://example.org" }]);
        expect(client.send).toHaveBeenLastCalledWith("PUT", "/api/raid-hub/links", { id: "h1", links: [{ label: "WCL", url: "https://example.org" }] });
        await saveRaidHubFeatures("h1", { bank: false });
        expect(client.send).toHaveBeenLastCalledWith("PUT", "/api/raid-hub/features", { id: "h1", features: { bank: false } });
    });
});
