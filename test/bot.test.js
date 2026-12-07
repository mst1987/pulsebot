// bot.js boots the web server independently of the Discord gateway, and a failed
// login must never crash the process. We mock the gateway + web server and drive
// the exported start() directly (require alone must not boot anything).

const mockStartWebServer = jest.fn();
const mockLogin = jest.fn(() => Promise.resolve("ok"));

jest.mock("../src/web/http/server", () => ({ startWebServer: mockStartWebServer }));
const mockStartJobs = jest.fn();
jest.mock("../src/web/http/jobs", () => ({ startJobs: mockStartJobs }));
jest.mock("../src/services/logcheck/logChannel", () => ({ handleLogMessage: jest.fn() }));
// The start-up upgrade of old settings files (#420) must not touch the real data/.
const mockMigrateSettings = jest.fn(() => ({ changes: [] }));
jest.mock("../src/stores/settings/settingsMigration", () => ({ migrateSettings: mockMigrateSettings }));
const mockGuard = jest.fn(async () => true);
jest.mock("../src/services/discord/botAccess", () => ({ guardInteraction: (...args) => mockGuard(...args) }));
jest.mock("dotenv", () => ({ config: jest.fn() }));
const mockHandleReaction = jest.fn(async () => "given");
jest.mock("../src/services/discord/roles/roleMessages", () => ({
    ...jest.requireActual("../src/services/discord/roles/roleMessages"),
    handleReaction: (...args) => mockHandleReaction(...args),
    handleReactionsCleared: (...args) => mockReactionsCleared(...args),
}));
const mockReactionsCleared = jest.fn(async () => "synced");
const mockMemberAdd = jest.fn();
const mockMemberRemove = jest.fn();
jest.mock("../src/services/discord/members/memberActivity", () => ({ onMemberAdd: (...a) => mockMemberAdd(...a), onMemberRemove: (...a) => mockMemberRemove(...a) }));
const mockUsageRecord = jest.fn();
jest.mock("../src/services/discord/commandUsage", () => ({ record: (...a) => mockUsageRecord(...a) }));
const mockPugInvites = { onMemberAdd: jest.fn(), onInviteCreate: jest.fn(), onInviteDelete: jest.fn(), startInviteCheck: jest.fn() };
jest.mock("../src/services/discord/pug/pugInvites", () => ({
    onMemberAdd: (...a) => mockPugInvites.onMemberAdd(...a),
    onInviteCreate: (...a) => mockPugInvites.onInviteCreate(...a),
    onInviteDelete: (...a) => mockPugInvites.onInviteDelete(...a),
    startInviteCheck: (...a) => mockPugInvites.startInviteCheck(...a),
}));
const mockVoiceState = jest.fn();
jest.mock("../src/services/voice/tempVoiceJob", () => ({ onVoiceStateUpdate: (...a) => mockVoiceState(...a) }));
jest.mock("discord.js", () => {
    // Keep the real exports (ChannelType, builders, Collection, …) so the real
    // command modules load; only replace Client so no gateway connection is made.
    const actual = jest.requireActual("discord.js");
    class Client {
        constructor(options) { this.options = options; this.commands = null; this._h = {}; this.login = mockLogin; }
        on(evt, cb) { this._h[evt] = cb; }
    }
    return { ...actual, Client };
});

const fs = require("fs");
const path = require("path");
const { tempStoreFile } = require("./helpers/tempStore");
const { cardText } = require("./helpers/cardText");
const bot = require("../src/bot");
// Captured before beforeEach clears the mocks: bot.js loads the env on require.
const dotenvCall = require("dotenv").config.mock.calls[0];

const OLD_TOKEN = process.env.DISCORDJS_BOT_TOKEN;

beforeEach(() => {
    jest.clearAllMocks();
    mockLogin.mockResolvedValue("ok");
    process.env.DISCORDJS_BOT_TOKEN = "tok";
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    console.log.mockRestore();
    console.warn.mockRestore();
    console.error.mockRestore();
    if (OLD_TOKEN === undefined) delete process.env.DISCORDJS_BOT_TOKEN;
    else process.env.DISCORDJS_BOT_TOKEN = OLD_TOKEN;
});

describe("bot start()", () => {
    it("loads the env file quietly (dotenv 17+ would print a line otherwise)", () => {
        expect(dotenvCall[0]).toEqual(expect.objectContaining({ quiet: true }));
        expect(dotenvCall[0].path).toMatch(/.env(.dev)?$/);
    });

    it("does not auto-boot on require (start is explicit)", () => {
        // require ran above without a token check firing; nothing was booted yet
        // beyond module load — startWebServer is only called via start().
        expect(typeof bot.start).toBe("function");
        expect(mockStartWebServer).not.toHaveBeenCalled();
    });

    it("loads commands and starts the web server, then logs in when a token is set", async () => {
        bot.start();
        // web server + commands come up synchronously, before any login attempt
        expect(mockStartWebServer).toHaveBeenCalledWith(bot.client);
        expect(bot.client.commands.size).toBeGreaterThan(0);
        // old settings files are upgraded once, before anything reads them
        expect(mockMigrateSettings).toHaveBeenCalledTimes(1);
        // login is deferred a microtask (so a synchronous token throw becomes a
        // catchable rejection); let it run before asserting
        await new Promise((r) => setImmediate(r));
        expect(mockLogin).toHaveBeenCalledWith("tok");
    });

    // #424: the background jobs start next to the server, not inside it.
    it("starts the background jobs right after the web server, with the client", () => {
        const order = [];
        mockStartWebServer.mockImplementation(() => order.push("server"));
        mockStartJobs.mockImplementation(() => order.push("jobs"));
        bot.start();
        expect(mockStartJobs).toHaveBeenCalledTimes(1);
        expect(mockStartJobs).toHaveBeenCalledWith(bot.client);
        expect(order).toEqual(["server", "jobs"]);
        mockStartWebServer.mockReset();
        mockStartJobs.mockReset();
    });

    it("keeps the web server up when the Discord login fails (non-fatal)", async () => {
        mockLogin.mockRejectedValue(new Error("TokenInvalid"));
        expect(() => bot.start()).not.toThrow();
        expect(mockStartWebServer).toHaveBeenCalledWith(bot.client);
        // let the caught rejection settle so it doesn't surface as unhandled
        await new Promise((r) => setImmediate(r));
        expect(console.error).toHaveBeenCalled();
    });

    it("loads every command module and refuses a name used twice (#413)", () => {
        bot.start();
        expect(bot.client.commands.get("event")).toBeDefined();
        expect(bot.client.commands.get("event-manage")).toBeDefined();
        const loaded = bot.client.commands;
        const dir = path.dirname(tempStoreFile("commands"));
        for (const folder of ["one", "two"]) {
            fs.mkdirSync(path.join(dir, folder));
            fs.writeFileSync(path.join(dir, folder, "x.js"), "module.exports = { name: \"twice\", execute() {} };");
        }
        expect(() => bot.loadCommands(dir)).toThrow(/Duplicate command name "twice"/);
        expect(bot.client.commands).toBe(loaded);
    });

    it("logs the Node version it actually runs on", () => {
        // PM2 spawns the app with its daemon's Node, so the startup log is the
        // only trustworthy record of the runtime version after an upgrade.
        bot.start();
        expect(console.log).toHaveBeenCalledWith(expect.stringContaining(`Node ${process.version}`));
    });

    it("starts the web server but skips login when no token is set", () => {
        delete process.env.DISCORDJS_BOT_TOKEN;
        bot.start();
        expect(mockStartWebServer).toHaveBeenCalledWith(bot.client);
        expect(mockLogin).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalled();
    });
});

describe("joins and leaves", () => {
    it("notes a join before the role syncs and a leave", async () => {
        const rosterRoleSync = require("../src/services/roster/rosterRoleSync");
        const rosterSpy = jest.spyOn(rosterRoleSync, "onGuildMemberAdd").mockImplementation(() => {});
        const member = { id: "100000000000000001", guild: { id: "900000000000000001" } };
        bot.client._h.guildMemberAdd(member);
        bot.client._h.guildMemberRemove(member);
        expect(mockMemberAdd).toHaveBeenCalledWith(member);
        expect(mockMemberRemove).toHaveBeenCalledWith(member);
        expect(rosterSpy).toHaveBeenCalledWith(member);
        // The join is noted before the roster role sync runs.
        expect(mockMemberAdd.mock.invocationCallOrder.at(-1)).toBeLessThan(rosterSpy.mock.invocationCallOrder[0]);
        // ...and its origin is looked up (#905)
        expect(mockPugInvites.onMemberAdd).toHaveBeenCalledWith(member);
        await new Promise((r) => setImmediate(r));
        rosterSpy.mockRestore();
    });
});

describe("invites (#905)", () => {
    const { Events, GatewayIntentBits } = jest.requireActual("discord.js");

    it("asks for the invite events and hands them to pugInvites", () => {
        expect(bot.client.options.intents).toContain(GatewayIntentBits.GuildInvites);
        const invite = { code: "abc", guild: { id: "900000000000000001" } };
        bot.client._h[Events.InviteCreate](invite);
        bot.client._h[Events.InviteDelete](invite);
        expect(mockPugInvites.onInviteCreate).toHaveBeenCalledWith(invite);
        expect(mockPugInvites.onInviteDelete).toHaveBeenCalledWith(invite);
    });
});

describe("temporary voice channels", () => {
    const { Events, GatewayIntentBits } = jest.requireActual("discord.js");

    it("asks for the voice states and hands them to the job, never throwing", () => {
        expect(bot.client.options.intents).toContain(GatewayIntentBits.GuildVoiceStates);
        bot.client._h[Events.VoiceStateUpdate]({ channelId: "a" }, { channelId: "b" });
        expect(mockVoiceState).toHaveBeenCalledWith({ channelId: "a" }, { channelId: "b" });
        mockVoiceState.mockImplementationOnce(() => { throw new Error("boom"); });
        expect(() => bot.client._h[Events.VoiceStateUpdate]({}, {})).not.toThrow();
    });
});

describe("role message reactions", () => {
    const { Events, GatewayIntentBits, Partials } = jest.requireActual("discord.js");

    it("asks for the reaction events and the partials of messages from before a restart", () => {
        expect(bot.client.options.intents).toContain(GatewayIntentBits.GuildMessageReactions);
        expect(bot.client.options.partials).toEqual(expect.arrayContaining([Partials.Message, Partials.Reaction, Partials.User]));
    });

    it("hands an added reaction (give) and a removed one (take) to the role messages", async () => {
        const reaction = { emoji: { name: "x" } };
        const user = { id: "1" };
        await bot.client._h[Events.MessageReactionAdd](reaction, user);
        await bot.client._h[Events.MessageReactionRemove](reaction, user);
        const opts = { commands: bot.client.commands };
        expect(mockHandleReaction.mock.calls).toEqual([[reaction, user, true, opts], [reaction, user, false, opts]]);
    });

    it("hands cleared reactions (all, or one emoji) to the role messages with the message", async () => {
        const message = { id: "m1" };
        await bot.client._h[Events.MessageReactionRemoveAll](message);
        await bot.client._h[Events.MessageReactionRemoveEmoji]({ message });
        expect(mockReactionsCleared.mock.calls).toEqual([[message], [message]]);
    });

    it("never lets a failing reaction escape the listener", async () => {
        mockHandleReaction.mockRejectedValueOnce(new Error("boom"));
        expect(() => bot.client._h[Events.MessageReactionAdd]({}, {})).not.toThrow();
        mockReactionsCleared.mockRejectedValueOnce(new Error("boom"));
        expect(() => bot.client._h[Events.MessageReactionRemoveAll]({})).not.toThrow();
        mockReactionsCleared.mockRejectedValueOnce(new Error("boom"));
        expect(() => bot.client._h[Events.MessageReactionRemoveEmoji](null)).not.toThrow();
        await new Promise((r) => setImmediate(r));
    });
});

describe("interactionCreate access gate", () => {
    function slash(commandName) {
        return {
            commandName,
            isCommand: () => true,
            isButton: () => false,
            isStringSelectMenu: () => false,
            isModalSubmit: () => false,
            replied: false,
            deferred: false,
            reply: jest.fn(),
        };
    }

    beforeEach(() => {
        delete process.env.DISCORDJS_BOT_TOKEN;
        bot.start();
    });

    it("runs the command when the gate allows it", async () => {
        const command = { name: "probe", data: { name: "probe" }, execute: jest.fn() };
        bot.client.commands.set("probe", command);
        mockGuard.mockResolvedValueOnce(true);
        const interaction = slash("probe");
        await bot.client._h.interactionCreate(interaction);
        expect(mockGuard).toHaveBeenCalledWith(interaction, command, bot.client.commands);
        expect(command.execute).toHaveBeenCalledWith(interaction, bot.client);
    });

    it("never hands a slash command to a component of the same key", async () => {
        const component = { name: "probe", accessOf: "logcheck", execute: jest.fn() };
        bot.client.commands.set("probe", component);
        const interaction = slash("probe");
        await bot.client._h.interactionCreate(interaction);
        expect(component.execute).not.toHaveBeenCalled();
        expect(cardText(interaction.reply.mock.calls[0][0])).toContain("Befehl nicht gefunden");
    });

    it("never runs the command when the gate refuses it", async () => {
        const command = { name: "probe", data: { name: "probe" }, execute: jest.fn() };
        bot.client.commands.set("probe", command);
        mockGuard.mockResolvedValueOnce(false);
        await bot.client._h.interactionCreate(slash("probe"));
        expect(command.execute).not.toHaveBeenCalled();
    });

    it("warns with the phases when the acknowledgement came late (instrumentation)", async () => {
        const command = {
            name: "probe", data: { name: "probe" },
            execute: jest.fn(async (i) => { i.deferred = true; }),
        };
        bot.client.commands.set("probe", command);
        const slow = { ...slash("probe"), createdTimestamp: Date.now() - 2600 };
        await bot.client._h.interactionCreate(slow);
        const warned = console.warn.mock.calls.map((c) => c.join(" ")).find((l) => l.includes("Slow acknowledgement"));
        expect(warned).toContain("probe");
        expect(warned).toMatch(/arrival 2\d{3} ms/);

        console.warn.mockClear();
        await bot.client._h.interactionCreate({ ...slash("probe"), createdTimestamp: Date.now() - 50 });
        expect(console.warn.mock.calls.map((c) => c.join(" ")).some((l) => l.includes("Slow acknowledgement"))).toBe(false);
    });

    it("measures a handler that throws too, and still answers the error", async () => {
        const command = { name: "probe", data: { name: "probe" }, execute: jest.fn(async () => { throw new Error("boom"); }) };
        bot.client.commands.set("probe", command);
        const i = { ...slash("probe"), createdTimestamp: Date.now() };
        await expect(bot.client._h.interactionCreate(i)).resolves.toBeUndefined();
        expect(i.reply).toHaveBeenCalled();
    });

    it("checks a button against its handler, looked up by the customId prefix", async () => {
        const command = { name: "logcheck-eval", accessOf: "logcheck", execute: jest.fn() };
        bot.client.commands.set("logcheck-eval", command);
        mockGuard.mockResolvedValueOnce(false);
        const interaction = { ...slash(undefined), customId: "logcheck-eval:42:all", isCommand: () => false, isButton: () => true };
        await bot.client._h.interactionCreate(interaction);
        expect(mockGuard).toHaveBeenCalledWith(interaction, command, bot.client.commands);
        expect(command.execute).not.toHaveBeenCalled();
    });
});

// The interaction router (#251): autocomplete and every select menu kind reach
// the command, looked up by commandName or by the customId before ":".
describe("bot interaction router", () => {
    function fakeInteraction(kind, extra = {}) {
        const guards = [
            "isAutocomplete", "isCommand", "isButton", "isStringSelectMenu", "isUserSelectMenu",
            "isRoleSelectMenu", "isChannelSelectMenu", "isMentionableSelectMenu", "isModalSubmit",
        ];
        const i = {
            replied: false, deferred: false, responded: false,
            reply: jest.fn(async () => {}), respond: jest.fn(async () => {}), followUp: jest.fn(async () => {}),
            ...extra,
        };
        for (const g of guards) i[g] = () => g === kind;
        return i;
    }

    beforeEach(() => {
        bot.client.commands = new (require("discord.js").Collection)();
    });

    it("notes the client language of every interaction, best-effort", async () => {
        const userPrefs = require("../src/stores/settings/userPrefsStore");
        const spy = jest.spyOn(userPrefs, "noteClientLang").mockImplementation(() => true);
        bot.client.commands.set("plain", { name: "plain", data: { name: "plain" }, execute: jest.fn() });
        const i = fakeInteraction("isAutocomplete", { commandName: "plain" });
        i.user = { id: "u1" };
        i.locale = "de";
        await bot.handleInteraction(i);
        expect(spy).toHaveBeenCalledWith("u1", "de");

        spy.mockImplementation(() => { throw new Error("disk full"); });
        const j = fakeInteraction("isAutocomplete", { commandName: "plain" });
        j.user = { id: "u2" };
        await expect(bot.handleInteraction(j)).resolves.toBeUndefined();
        expect(j.respond).toHaveBeenCalledWith([]);
        spy.mockRestore();
    });

    it("gates autocomplete like the command: a refused user gets no suggestions", async () => {
        const cmd = { name: "council", data: { name: "council" }, execute: jest.fn(), autocomplete: jest.fn(async () => {}) };
        bot.client.commands.set("council", cmd);
        mockGuard.mockResolvedValueOnce(false);
        const i = fakeInteraction("isAutocomplete", { commandName: "council" });
        await bot.handleInteraction(i);
        expect(mockGuard).toHaveBeenCalledWith(i, cmd, bot.client.commands);
        expect(cmd.autocomplete).not.toHaveBeenCalled();
    });

    it("hands autocomplete to the command's autocomplete()", async () => {
        const cmd = { name: "raid", data: { name: "raid" }, execute: jest.fn(), autocomplete: jest.fn(async () => {}) };
        bot.client.commands.set("raid", cmd);
        const i = fakeInteraction("isAutocomplete", { commandName: "raid" });
        await bot.handleInteraction(i);
        expect(cmd.autocomplete).toHaveBeenCalledWith(i);
        expect(cmd.execute).not.toHaveBeenCalled();
        expect(i.reply).not.toHaveBeenCalled();
    });

    it("answers autocomplete with an empty list when the command has none or throws", async () => {
        bot.client.commands.set("plain", { name: "plain", data: { name: "plain" }, execute: jest.fn() });
        const i = fakeInteraction("isAutocomplete", { commandName: "plain" });
        await bot.handleInteraction(i);
        expect(i.respond).toHaveBeenCalledWith([]);
        expect(i.reply).not.toHaveBeenCalled();

        bot.client.commands.set("boom", { name: "boom", data: { name: "boom" }, execute: jest.fn(), autocomplete: jest.fn(async () => { throw new Error("x"); }) });
        const j = fakeInteraction("isAutocomplete", { commandName: "boom" });
        await bot.handleInteraction(j);
        expect(j.respond).toHaveBeenCalledWith([]);

        const k = fakeInteraction("isAutocomplete", { commandName: "unknown" });
        await bot.handleInteraction(k);
        expect(k.respond).toHaveBeenCalledWith([]);
        expect(k.reply).not.toHaveBeenCalled();
    });

    it.each(["isUserSelectMenu", "isRoleSelectMenu", "isChannelSelectMenu", "isStringSelectMenu", "isButton", "isModalSubmit"])(
        "routes a %s interaction by its customId prefix",
        async (kind) => {
            const cmd = { name: "pick", execute: jest.fn(async () => {}) };
            bot.client.commands.set("pick", cmd);
            const i = fakeInteraction(kind, { customId: "pick:123" });
            await bot.handleInteraction(i);
            expect(cmd.execute).toHaveBeenCalledWith(i, bot.client);
        },
    );

    it("routes the message context menu \"Event verwalten\" by its command name, through the gate (#288)", async () => {
        // A context menu is an application command: isCommand() is true for it in discord.js.
        const real = require("../src/commands/event/eventManageContext");
        const cmd = { ...real, execute: jest.fn() };
        bot.client.commands.set(real.name, cmd);
        const i = fakeInteraction("isCommand", { commandName: "Event verwalten", targetId: "m1", isMessageContextMenuCommand: () => true });
        await bot.handleInteraction(i);
        expect(mockGuard).toHaveBeenCalledWith(i, cmd, bot.client.commands);
        expect(cmd.execute).toHaveBeenCalledWith(i, bot.client);
        expect(real.accessOf).toBe("event");
    });

    describe("command statistics", () => {
        beforeEach(() => mockUsageRecord.mockReset());

        it("counts a slash command that ran as ok", async () => {
            bot.client.commands.set("gearcheck", { name: "gearcheck", data: { name: "gearcheck" }, execute: jest.fn(async () => {}) });
            const i = fakeInteraction("isCommand", { commandName: "gearcheck" });
            await bot.handleInteraction(i);
            expect(mockUsageRecord).toHaveBeenCalledTimes(1);
            expect(mockUsageRecord).toHaveBeenCalledWith(i, "ok");
        });

        it("counts a refused command as denied and a throwing one as error", async () => {
            bot.client.commands.set("probe", { name: "probe", data: { name: "probe" }, execute: jest.fn(async () => { throw new Error("boom"); }) });
            mockGuard.mockResolvedValueOnce(false);
            const refused = fakeInteraction("isCommand", { commandName: "probe" });
            await bot.handleInteraction(refused);
            expect(mockUsageRecord).toHaveBeenLastCalledWith(refused, "denied");

            const failed = fakeInteraction("isCommand", { commandName: "probe" });
            await bot.handleInteraction(failed);
            expect(mockUsageRecord).toHaveBeenLastCalledWith(failed, "error");
            expect(mockUsageRecord).toHaveBeenCalledTimes(2);
        });

        it("does not count autocomplete, buttons, selects or modals", async () => {
            const cmd = { name: "pick", data: { name: "pick" }, execute: jest.fn(async () => {}), autocomplete: jest.fn(async () => {}) };
            bot.client.commands.set("pick", cmd);
            await bot.handleInteraction(fakeInteraction("isAutocomplete", { commandName: "pick" }));
            for (const kind of ["isButton", "isStringSelectMenu", "isModalSubmit"]) {
                await bot.handleInteraction(fakeInteraction(kind, { customId: "pick:1" }));
            }
            expect(cmd.execute).toHaveBeenCalledTimes(3);
            expect(mockUsageRecord).not.toHaveBeenCalled();
        });

        it("does not count an unknown command", async () => {
            await bot.handleInteraction(fakeInteraction("isCommand", { commandName: "nope" }));
            expect(mockUsageRecord).not.toHaveBeenCalled();
        });
    });

    it("ignores interaction kinds it does not route", async () => {
        const i = fakeInteraction("somethingElse", { customId: "pick" });
        await bot.handleInteraction(i);
        expect(i.reply).not.toHaveBeenCalled();
    });

    it("keeps the name:args lookup", () => {
        expect(bot.lookupKey({ customId: "logcheck-eval:42" })).toBe("logcheck-eval");
        expect(bot.lookupKey({ commandName: "signup", customId: "x:y" })).toBe("signup");
    });
});
