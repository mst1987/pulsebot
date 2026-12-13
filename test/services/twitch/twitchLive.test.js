// The page's live data: memory only, filled by the job, Twitch's picture host only.
const live = require("../../../src/services/twitch/twitchLive");

afterEach(() => live._resetForTests());

describe("thumbnailOf", () => {
    it("fills in a fixed size", () => {
        expect(live.thumbnailOf("https://static-cdn.jtvnw.net/previews-ttv/live_user_anna-{width}x{height}.jpg"))
            .toBe(`https://static-cdn.jtvnw.net/previews-ttv/live_user_anna-${live.THUMB_WIDTH}x${live.THUMB_HEIGHT}.jpg`);
    });

    it.each([
        "", null, undefined, "http://static-cdn.jtvnw.net/x.jpg", "https://static-cdn.jtvnw.net.evil.com/x.jpg",
        "https://evil.com/https://static-cdn.jtvnw.net/x.jpg", "javascript:alert(1)",
    ])("lets %j not through", (url) => {
        expect(live.thumbnailOf(url)).toBe("");
    });
});

describe("noteLive / noteOffline / liveOf", () => {
    const stream = { title: "Raid", game_name: "World of Warcraft", viewer_count: "12", thumbnail_url: "https://static-cdn.jtvnw.net/a-{width}x{height}.jpg" };

    it("keeps what the last check saw, per server and login", () => {
        live.noteLive("g1", "anna", stream, 5);
        expect(live.liveOf("g1", "anna")).toEqual({
            title: "Raid", game: "World of Warcraft", viewers: 12, thumbnail: "https://static-cdn.jtvnw.net/a-440x248.jpg", seenAt: 5,
        });
        expect(live.liveOf("g2", "anna")).toBeNull();
    });

    it("copes with missing fields", () => {
        live.noteLive("g1", "anna", {}, 1);
        expect(live.liveOf("g1", "anna")).toEqual({ title: "", game: "", viewers: 0, thumbnail: "", seenAt: 1 });
    });

    it("forgets a stream that went offline", () => {
        live.noteLive("g1", "anna", stream, 5);
        live.noteOffline("g1", "anna");
        expect(live.liveOf("g1", "anna")).toBeNull();
    });
});
