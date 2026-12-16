// Tactic profiles of the raid plan (src/stores/raidplan/raidplanProfileStore.js).
const { tempStoreFile } = require("../../helpers/tempStore");
const profiles = require("../../../src/stores/raidplan/raidplanProfileStore");
const S = "100000000000000001";

/** The server's own profiles, without the shipped Forever guides. */
const own = (server = S) => profiles.listProfiles(server).filter((p) => !p.builtin);

beforeEach(() => profiles.useFile(tempStoreFile("raidplan-profiles.json")));
afterAll(() => profiles.useFile());

describe("profiles", () => {
    it("starts with only the shipped Forever guides", () => {
        expect(own()).toEqual([]);
        const shipped = profiles.listProfiles(S);
        expect(shipped.length).toBe(19);
        expect(shipped.every((p) => p.builtin && p.versionId === "forever" && p.id.startsWith("def:") && p.serverId === "")).toBe(true);
        expect(profiles.categories(shipped)).toEqual(["Bosskunde"]);
        expect(profiles.listProfiles("")).toEqual([]);
    });

    it("finds a shipped guide by id but refuses to change or delete it", () => {
        const id = "def:forever-hyjal/the-wild-king";
        expect(profiles.getProfile(S, id)).toMatchObject({ id, builtin: true, bossKey: "forever-hyjal/the-wild-king" });
        expect(profiles.getProfile("", id)).toBeNull();
        expect(profiles.updateProfile(S, id, { name: "Mine" })).toMatchObject({ code: "invalid" });
        expect(profiles.deleteProfile(S, id)).toMatchObject({ code: "invalid" });
        expect(profiles.getProfile(S, id).name).not.toBe("Mine");
    });

    it("creates a profile with rows and keeps only the row titles", () => {
        const r = profiles.createProfile(S, {
            name: "  Tanks P1 ", category: " Tank ", bossKey: "bt/supremus",
            targets: [{ title: "Main-Tank", userIds: ["u1"] }, { title: "  " }, "Off-Tank"], notes: "n",
        });
        expect(r.profile).toMatchObject({ name: "Tanks P1", category: "Tank", bossKey: "bt/supremus", notes: "n" });
        expect(r.profile.targets).toEqual([{ title: "Main-Tank" }, { title: "Off-Tank" }]);
        expect(r.profile.id).toMatch(/^[0-9a-f]{12}$/);
        expect(profiles.getProfile(S, r.profile.id)).toEqual(r.profile);
    });

    it("needs a name and refuses bad fields", () => {
        expect(profiles.createProfile(S, { name: "  " }).code).toBe("invalid");
        expect(profiles.createProfile(S, {}).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "x".repeat(41) }).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "a", category: "c".repeat(31) }).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "a", bossKey: "bt/nobody" }).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "a", targets: "rows" }).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "a", targets: Array.from({ length: 31 }, () => ({ title: "t" })) }).code).toBe("invalid");
        expect(profiles.createProfile(S, { name: "a", notes: "n".repeat(1001) }).code).toBe("invalid");
        expect(own()).toEqual([]);
    });

    it("takes a whole instance or no boss (every boss) as scope", () => {
        expect(profiles.createProfile(S, { name: "a", bossKey: "bt" }).profile.bossKey).toBe("bt");
        expect(profiles.createProfile(S, { name: "b" }).profile.bossKey).toBe("");
    });

    it("takes a Forever boss, whose instance id carries a hyphen", () => {
        expect(profiles.createProfile(S, { name: "f", bossKey: "forever-hyjal/the-wild-king" }).profile.bossKey).toBe("forever-hyjal/the-wild-king");
        expect(profiles.createProfile(S, { name: "g", bossKey: "forever-hyjal/nope" }).code).toBe("invalid");
    });

    it("lists by category, then name, and offers the categories in use", () => {
        profiles.createProfile(S, { name: "Zeta", category: "Heiler" });
        profiles.createProfile(S, { name: "Alpha", category: "Tank" });
        profiles.createProfile(S, { name: "Beta", category: "Heiler" });
        profiles.createProfile(S, { name: "Ohne" });
        expect(own().map((p) => p.name)).toEqual(["Ohne", "Beta", "Zeta", "Alpha"]);
        expect(profiles.categories(profiles.listProfiles(S))).toEqual(["Bosskunde", "Heiler", "Tank"]);
    });

    it("renames and changes a profile without touching the other fields", () => {
        const { profile } = profiles.createProfile(S, { name: "Alt", category: "Tank", targets: [{ title: "MT" }] });
        const r = profiles.updateProfile(S, profile.id, { name: "Neu" }, { now: 5 });
        expect(r.profile).toMatchObject({ id: profile.id, name: "Neu", category: "Tank", targets: [{ title: "MT" }], updatedAt: 5 });
        expect(profiles.updateProfile(S, profile.id, { category: "" }).profile.category).toBe("");
        expect(profiles.updateProfile(S, profile.id, { name: "" }).code).toBe("invalid");
        expect(profiles.updateProfile(S, "nope", { name: "x" }).code).toBe("not_found");
        expect(profiles.getProfile(S, profile.id).name).toBe("Neu");
    });

    it("deletes a profile", () => {
        const { profile } = profiles.createProfile(S, { name: "Weg" });
        expect(profiles.deleteProfile(S, profile.id)).toBe(true);
        expect(profiles.deleteProfile(S, profile.id)).toBe(false);
        expect(profiles.getProfile(S, profile.id)).toBeNull();
        expect(profiles.getProfile(S, "")).toBeNull();
    });

    it("stops at 200 profiles", () => {
        for (let i = 0; i < profiles.LIMITS.profiles; i += 1) expect(profiles.createProfile(S, { name: `p${i}` }).profile).toBeTruthy();
        expect(profiles.createProfile(S, { name: "one too many" }).code).toBe("invalid");
    });
});
