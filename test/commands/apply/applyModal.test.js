jest.mock("../../../src/classes/warcraftlogs.js", () =>
    jest.fn().mockImplementation(() => ({}))
);
jest.mock("../../../src/utils/logcheck/applicant.js");
// The links of the application's version (#553): Classic's point at the vanilla sites.
jest.mock("../../../src/services/versions/versionSettings.js", () => ({
    versionLabel: (id) => ({ tbc: "TBC Anniversary", classic: "Classic Era" }[id] || id),
    versionLinks: (id) => {
        const versionId = id || "tbc";
        const host = versionId === "classic" ? "vanilla" : "fresh";
        return {
            versionId,
            armory: (c) => `https://armory.test/${versionId}/${c}`,
            wcl: (c) => `https://${host}.warcraftlogs.com/character/eu/x/${c}`,
        };
    },
}));

// The application channel + officer role per server (#924): guild-1 has both, other servers none.
jest.mock("../../../src/services/discord/servers/serverDefaults.js", () => ({
    applicationChannelId: jest.fn((guildId) => (guildId === "guild-1" ? "111111111111111111" : "")),
    officerRoleId: jest.fn((guildId) => (guildId === "guild-1" ? "222222222222222222" : "")),
}));

const command = require("../../../src/commands/apply/applyModal.js");
const serverDefaults = require("../../../src/services/discord/servers/serverDefaults.js");
const { pendingApplications } = require("../../../src/utils/recruitment/applicationState.js");
const { analyzeApplicant, applicantSource } = require("../../../src/utils/logcheck/applicant.js");
const { mockInteraction } = require("../../helpers/mockInteraction.js");
const discordClient = require("../../helpers/discordClient.js");
const { cardText } = require("../../helpers/cardText.js");

function makeClient() {
    const threadSend = jest.fn().mockResolvedValue(undefined);
    const threadDelete = jest.fn().mockResolvedValue(undefined);
    const thread = { send: threadSend, delete: threadDelete };
    const threadsCreate = jest.fn().mockResolvedValue(thread);
    const channel = discordClient.makeChannel({ id: "applications", guildId: "guild-1", threads: { create: threadsCreate } });
    const client = discordClient.makeClient({ channels: [channel] });
    // Any id answers the application channel (serverDefaults is mocked above).
    client.channels.fetch.mockResolvedValue(channel);
    return { client, threadSend, threadsCreate, threadDelete };
}

/** The text of every message sent into the thread (plain content or card). */
const textsOf = (calls) => calls.map((c) => [c[0].content || "", cardText(c[0])].filter(Boolean).join("\n"));
/** The text of the last editReply to the applicant. */
const repliedText = (interaction) => cardText(interaction.editReply.mock.calls.slice(-1)[0][0]);

// Discord's limits: 1024 per embed field value, 2000 per message content
function embedFieldValues(calls) {
    return calls.flatMap((c) => (c[0].embeds || []).flatMap((e) => (e.fields || []).map((f) => f.value)));
}

describe("commands/apply/applyModal", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        pendingApplications.clear();
        applicantSource.mockReturnValue({ ready: true });
    });

    it("exports the handler for the \"apply-modal\" customId", () => {
        expect(command.name).toBe("apply-modal");
        expect(typeof command.description).toBe("string");
        expect(typeof command.execute).toBe("function");
    });

    it("creates a thread, posts the application, and clears the pending entry", async () => {
        analyzeApplicant.mockResolvedValue(null); // no parses -> best-effort branch
        const { client, threadSend, threadsCreate } = makeClient();
        const interaction = mockInteraction({
            userId: "user-5",
            options: {
                characterName: "Testchar",
                armoryLink: "",
                logsLink: "",
                description: "Hallo",
            },
        });
        pendingApplications.set("user-5", { class: "warrior", className: "Warrior", spec: "Fury" });

        await command.execute(interaction, client);

        expect(interaction.deferReply).toHaveBeenCalledTimes(1);
        // thread name is "<spec> - <char>"
        expect(threadsCreate).toHaveBeenCalledWith(
            expect.objectContaining({ name: "Fury - Testchar" })
        );
        expect(threadSend).toHaveBeenCalled();
        // the "no parses found" fallback message is sent
        expect(textsOf(threadSend.mock.calls).some((c) => c.includes("Keine Warcraft-Logs-Parses"))).toBe(true);
        expect(repliedText(interaction)).toContain("eingereicht");
        // pending entry is consumed
        expect(pendingApplications.has("user-5")).toBe(false);
    });

    it("moves an over-long description into its own message instead of the embed", async () => {
        analyzeApplicant.mockResolvedValue(null);
        const { client, threadSend } = makeClient();
        const longText = "a".repeat(1400); // modal allows 1500, embed fields only 1024
        const interaction = mockInteraction({
            userId: "user-7",
            options: { characterName: "Longtext", description: longText },
        });

        await command.execute(interaction, client);

        // the embed itself stays valid
        for (const value of embedFieldValues(threadSend.mock.calls)) {
            expect(value.length).toBeLessThanOrEqual(1024);
        }
        // and the full text is posted separately
        const descriptionMessage = textsOf(threadSend.mock.calls).find((c) => c.includes("Über den Bewerber"));
        expect(descriptionMessage).toContain(longText);
        expect(repliedText(interaction)).toContain("eingereicht");
    });

    it("falls back to a plain message when the embed is rejected", async () => {
        analyzeApplicant.mockResolvedValue(null);
        const { client, threadSend, threadDelete } = makeClient();
        threadSend.mockRejectedValueOnce(Object.assign(new Error("Invalid Form Body"), { code: 50035 }));
        const interaction = mockInteraction({
            userId: "user-8",
            options: { characterName: "Fallbackchar", description: "kurz" },
        });
        pendingApplications.set("user-8", { class: "mage", className: "Mage", spec: "Fire" });

        await command.execute(interaction, client);

        const contents = textsOf(threadSend.mock.calls);
        expect(contents.some((c) => c.includes("Fallbackchar"))).toBe(true);
        expect(contents.some((c) => c.includes("kurz"))).toBe(true);
        // the thread is usable, so it must not be removed
        expect(threadDelete).not.toHaveBeenCalled();
        expect(repliedText(interaction)).toContain("eingereicht");
    });

    it("removes the thread when nothing could be posted into it", async () => {
        const { client, threadSend, threadDelete } = makeClient();
        threadSend.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
        const interaction = mockInteraction({
            userId: "user-9",
            options: { characterName: "Ghost", description: "x" },
        });

        await command.execute(interaction, client);

        expect(threadDelete).toHaveBeenCalled();
        expect(repliedText(interaction)).toContain("Fehler beim Einreichen");
    });

    it("posts to the application channel of the server /apply ran on and pings its officer role (#924)", async () => {
        analyzeApplicant.mockResolvedValue(null);
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-g", options: { characterName: "Gil", description: "hi" } });

        await command.execute(interaction, client);

        expect(serverDefaults.applicationChannelId).toHaveBeenCalledWith("guild-1");
        expect(client.channels.fetch).toHaveBeenCalledWith("111111111111111111");
        expect(threadSend.mock.calls[0][0].content).toContain("<@&222222222222222222>");
    });

    it("posts nothing on a server without an application channel and tells the applicant (#924)", async () => {
        const { client, threadsCreate } = makeClient();
        const interaction = mockInteraction({
            userId: "user-h",
            options: { characterName: "Nobody", description: "x" },
            guild: { id: "guild-2", emojis: { cache: new Map() } },
        });

        await command.execute(interaction, client);

        expect(client.channels.fetch).not.toHaveBeenCalled();
        expect(threadsCreate).not.toHaveBeenCalled();
        expect(repliedText(interaction)).toContain("kein Bewerbungs-Kanal");
    });

    it("posts nothing when the set channel lives on another server and tells the applicant like without one (#924)", async () => {
        const { client, threadsCreate } = makeClient();
        client.channels.fetch.mockResolvedValueOnce(discordClient.makeChannel({ id: "elsewhere", guildId: "guild-9", threads: { create: threadsCreate } }));
        const interaction = mockInteraction({ userId: "user-x", options: { characterName: "Wanderer", description: "x" } });

        await command.execute(interaction, client);

        expect(threadsCreate).not.toHaveBeenCalled();
        expect(repliedText(interaction)).toContain("kein Bewerbungs-Kanal");
    });

    it("reports an error to the user when thread creation fails", async () => {
        const { client } = makeClient();
        client.channels.fetch.mockRejectedValueOnce(new Error("no channel"));
        const interaction = mockInteraction({
            userId: "user-6",
            options: { characterName: "Boom", description: "x" },
        });

        await command.execute(interaction, client);

        expect(repliedText(interaction)).toContain("Fehler beim Einreichen");
    });

    it("uses the links and log lookup of the application's version (#553)", async () => {
        analyzeApplicant.mockResolvedValue(null);
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-c", options: { characterName: "Nera", description: "hi" } });
        pendingApplications.set("user-c", { versionId: "classic", class: "mage", className: "Mage", spec: "Frost" });

        await command.execute(interaction, client);

        const fields = threadSend.mock.calls[0][0].embeds[0].fields;
        expect(fields).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: "Version", value: "Classic Era" }),
            expect.objectContaining({ name: "Armory (automatisch ermittelt)", value: "https://armory.test/classic/Nera" }),
            expect.objectContaining({ name: "WarcraftLogs (automatisch ermittelt)", value: "https://vanilla.warcraftlogs.com/character/eu/x/Nera" }),
        ]));
        expect(applicantSource).toHaveBeenCalledWith("classic", { guildId: "" });
        expect(analyzeApplicant).toHaveBeenCalledWith(expect.anything(), "Nera", { className: "Mage", spec: "Frost" }, { versionId: "classic", guildId: "" });
    });

    it("an application without a remembered version is a TBC one", async () => {
        analyzeApplicant.mockResolvedValue(null);
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-t", options: { characterName: "Old", description: "x" } });

        await command.execute(interaction, client);

        const fields = threadSend.mock.calls[0][0].embeds[0].fields;
        expect(fields).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Version", value: "TBC Anniversary" })]));
    });

    it("says so instead of guessing when the version has no log lookup", async () => {
        applicantSource.mockReturnValue({ ready: false });
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-n", options: { characterName: "Nera", description: "x" } });
        pendingApplications.set("user-n", { versionId: "classic" });

        await command.execute(interaction, client);

        const contents = textsOf(threadSend.mock.calls);
        expect(contents.some((c) => c.includes("Keine Log-Analyse") && c.includes("Classic Era"))).toBe(true);
        expect(analyzeApplicant).not.toHaveBeenCalled();
    });

    it("names a version's own potion groups, without ticks for the spec", async () => {
        analyzeApplicant.mockResolvedValue({
            overview: [{ percentile: 91, encounterName: "Boss", spec: "Fire", total: 900 }],
            last: { reportID: "R1", startTime: 0 }, relevant: [], reportUrl: "https://forever.warcraftlogs.com/reports/R1",
            potionGroups: [{ key: "combat", label: "Kampf" }, { key: "mana", label: "Mana" }], potions: { combat: 2, mana: 1 },
            consumables: { flask: 100, elixir: 50, food: 0, weaponOiled: false },
        });
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-f", options: { characterName: "Nera", description: "x" } });
        pendingApplications.set("user-f", { versionId: "classic" });

        await command.execute(interaction, client);

        const text = JSON.stringify(threadSend.mock.calls.flatMap((c) => c[0].embeds || []));
        expect(text).toContain("Kampf: 2 · Mana: 1");
        expect(text).toContain("ohne Verbesserung");
        expect(text).not.toMatch(/Destruction|geölt|passend für Spec/);
    });

    it("links the last raid on the version's log site", async () => {
        analyzeApplicant.mockResolvedValue({
            overview: [{ percentile: 91, encounterName: "Ragnaros", spec: "Frost", total: 900 }],
            last: { reportID: "R1", startTime: 0 }, relevant: ["mana"], reportUrl: "https://vanilla.warcraftlogs.com/reports/R1",
        });
        const { client, threadSend } = makeClient();
        const interaction = mockInteraction({ userId: "user-r", options: { characterName: "Nera", description: "x" } });
        pendingApplications.set("user-r", { versionId: "classic" });

        await command.execute(interaction, client);

        const urls = threadSend.mock.calls.flatMap((c) => (c[0].embeds || []).map((e) => e.url)).filter(Boolean);
        expect(urls).toEqual(["https://vanilla.warcraftlogs.com/reports/R1"]);
    });
});
