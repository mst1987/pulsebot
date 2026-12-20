// The game data API (api/system/gameData.ts): addresses, and "Jetzt prüfen"
// answering 409 as a state instead of an error.
import { afterEach, describe, expect, it, vi } from "vitest";
import { getGameData, runGameData, saveGameDataChannel } from "../gameData";
import { gameDataView } from "../../../test/gameDataFixtures";

function answer(status: number, body: unknown) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })));
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("api/system/gameData.ts", () => {
    it("loads the view from /api/system/game-data", async () => {
        answer(200, { data: gameDataView() });
        expect((await getGameData()).schedule).toBe("07:00 Europe/Berlin");
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/system/game-data");
    });

    it("starts a run with POST and hands back the new view", async () => {
        answer(200, { data: gameDataView() });
        const result = await runGameData();
        expect(result.busy).toBe(false);
        expect(result.busy === false && result.view.reports).toHaveLength(2);
        const [url, init] = vi.mocked(fetch).mock.calls[0];
        expect(url).toBe("/api/system/game-data/run");
        expect((init as RequestInit).method).toBe("POST");
    });

    it("answers 409 with busy instead of throwing", async () => {
        answer(409, { error: { code: "busy", message: "läuft schon" } });
        expect(await runGameData()).toEqual({ busy: true });
    });

    it("throws the API error of a failed run", async () => {
        answer(500, { error: { code: "internal", message: "kaputt" } });
        await expect(runGameData()).rejects.toEqual({ code: "internal", message: "kaputt" });
    });

    it("throws http_<status> for a non-JSON answer", async () => {
        answer(404, "<html>not found</html>");
        await expect(runGameData()).rejects.toMatchObject({ code: "http_404" });
    });

    it("saves the channel with PUT, null for web only", async () => {
        answer(200, { data: gameDataView({ channelId: null }) });
        await saveGameDataChannel(null);
        const [url, init] = vi.mocked(fetch).mock.calls[0];
        expect(url).toBe("/api/system/game-data/settings");
        expect((init as RequestInit).method).toBe("PUT");
        expect(JSON.parse(String((init as RequestInit).body))).toEqual({ channelId: null });
    });
});
