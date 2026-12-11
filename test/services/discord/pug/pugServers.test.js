// Which servers are PuG servers: the light check the newest raids and the onboarding share.
jest.mock("../../../../src/stores/settings/configStore", () => ({ getConfig: jest.fn(() => ({})) }));

const { getConfig } = require("../../../../src/stores/settings/configStore");
const { pugServerIds, isPugServer } = require("../../../../src/services/discord/pug/pugServers");

const PUG = "111111111111111111";
const MAIN = "222222222222222222";
const config = { discordServers: { servers: [{ guildId: PUG, pug: true }, { guildId: MAIN }, null, { guildId: " ", pug: true }] } };

describe("services/discord/pug/pugServers", () => {
    it("lists the servers marked as PuG server", () => {
        expect(pugServerIds(config)).toEqual([PUG]);
        expect(isPugServer(PUG, config)).toBe(true);
        expect(isPugServer(MAIN, config)).toBe(false);
        expect(isPugServer("", config)).toBe(false);
    });

    it("reads the stored config when none is passed", () => {
        getConfig.mockReturnValue(config);
        expect(pugServerIds()).toEqual([PUG]);
        expect(isPugServer(PUG)).toBe(true);
    });

    it("finds none without servers", () => {
        expect(pugServerIds({})).toEqual([]);
        expect(pugServerIds(null)).toEqual([]);
    });
});
