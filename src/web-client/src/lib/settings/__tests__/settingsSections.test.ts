// The layout of the two settings pages (settingsSections.ts, #1169): which
// sections exist, under which heading, which ones only a full admin opens, which
// ones save themselves, and where an id from an older layout lands.
import { describe, expect, it } from "vitest";
import {
    LEGACY_SECTIONS, SECTION_PARAM_IDS, SETTINGS_SECTIONS, groupLabel, groupedSections, resolveSection, savesWithForm, sectionCrumb, sectionLabel,
    SCOPE_PATH, legacyTabTarget, sectionElsewhere, sectionParamIds, sectionsFor, visibleSections, type SettingsGroup, type SettingsNavGroup,
} from "../settingsSections";
import { inLang } from "../../../test/i18n";
import { isUiIcon } from "../../ui/iconSet";

const ids = () => SETTINGS_SECTIONS.map((s) => s.id);
const byId = (id: string) => SETTINGS_SECTIONS.find((s) => s.id === id);
const idsOf = (list: { id: string }[]) => list.map((s) => s.id);

describe("the sections", () => {
    it("lists every section once, with an icon of the set and its texts (#951)", () => {
        expect(new Set(ids()).size).toBe(ids().length);
        for (const s of SETTINGS_SECTIONS) {
            // a missing text would come back as its key
            const label = sectionLabel(s);
            const crumb = sectionCrumb(s);
            expect({ id: s.id, icon: isUiIcon(s.icon), label: !!label && !label.startsWith("settings."), crumb: !!crumb && !crumb.startsWith("settings.") })
                .toEqual({ id: s.id, icon: true, label: true, crumb: true });
        }
        expect(sectionLabel(SETTINGS_SECTIONS[0])).toBe("Zugang");
    });

    it("puts the server's sections under <server>, Discord and Spiel, the shared ones under Verbund and Technik (#1169)", () => {
        expect(groupedSections(sectionsFor("server", true)).map((g) => [g.group, idsOf(g.items)])).toEqual([
            ["server", ["zugang", "kategorien"]],
            ["discord", ["kanaele", "auftritt"]],
            ["game", ["version", "quellen"]],
        ]);
        expect(groupedSections(sectionsFor("all", true)).map((g) => [g.group, idsOf(g.items)])).toEqual([
            ["verbund", ["verbund", "vollAdmins"]],
            ["technik", ["zugangsdaten", "spielversionen", "addons"]],
        ]);
    });

    it("heads the first group with the active server's name, the others with a word", () => {
        expect(groupLabel("server", "Pulse PuGs")).toBe("Pulse PuGs");
        expect(groupLabel("server")).toBe("Server");
        expect((["discord", "game", "verbund", "technik"] as SettingsNavGroup[]).map((g) => groupLabel(g))).toEqual(["Discord", "Spiel", "Verbund", "Technik"]);
    });

    it("names the sections and groups in English once the page is switched", async () => {
        await inLang("en", () => {
            expect(sectionLabel(SETTINGS_SECTIONS[0])).toBe("Access");
            expect(groupLabel("game")).toBe("Game");
            expect(groupLabel("technik")).toBe("Technical");
        });
    });

    it("keeps the sections of a heading together, so every heading prints once", () => {
        // groupedSections() only bundles neighbours: a section listed away from
        // its heading would silently print that heading a second time.
        const headings = groupedSections(SETTINGS_SECTIONS).map((g) => g.group);
        expect(headings).toEqual([...new Set(headings)]);
        expect(groupedSections(SETTINGS_SECTIONS).flatMap((g) => g.items)).toEqual(SETTINGS_SECTIONS);
    });

    it("bundles neighbours only", () => {
        const s = (id: string, navGroup: SettingsNavGroup) => ({ id, group: "server" as SettingsGroup, navGroup, icon: "x" });
        expect(groupedSections([s("a", "server"), s("b", "server"), s("c", "game"), s("d", "server")]).map((g) => [g.group, g.items.map((i) => i.id)]))
            .toEqual([["server", ["a", "b"]], ["game", ["c"]], ["server", ["d"]]]);
    });
});

describe("who sees which section", () => {
    it("marks access, the network, the full admins and the addons full-admin-only", () => {
        // The API is the real gate (ACCESS_KEYS / GUILD_KEYS with requireFullAdmin),
        // but a field shown to someone who cannot save it is a trap.
        for (const id of ["zugang", "verbund", "vollAdmins", "addons"]) expect({ id, adminOnly: byId(id)?.adminOnly }).toEqual({ id, adminOnly: true });
        expect(visibleSections(true)).toEqual(SETTINGS_SECTIONS);
        expect(idsOf(sectionsFor("server", false))).toEqual(["kategorien", "kanaele", "auftritt", "version", "quellen"]);
        expect(idsOf(sectionsFor("all", false))).toEqual(["zugangsdaten", "spielversionen"]);
    });

    it("opens the first section the user may see when the remembered one is out of reach", () => {
        const limited = sectionsFor("server", false);
        expect(resolveSection("zugang", limited)).toBe("kategorien");
        expect(resolveSection("berechtigungen", limited)).toBe("kategorien");
        expect(resolveSection("gibtsnicht", sectionsFor("server", true))).toBe("zugang");
        expect(resolveSection("logs", limited)).toBe("kanaele");
    });
});

describe("ids of older layouts", () => {
    it("redirects every old id to a section that exists", () => {
        // Links such as ?section=raidchars and ids remembered from older builds
        // have to land where the setting lives now.
        expect(LEGACY_SECTIONS).toEqual({
            berechtigungen: "zugang", raids: "kanaele", logs: "kanaele", recruitment: "kanaele", twitch: "auftritt",
            versionlinks: "version", topitems: "version", loot: "version", raidsheets: "quellen", raidhelper: "quellen",
            raidchars: "kategorien", kategorieversion: "kategorien",
            discordserver: "verbund", serverplans: "verbund",
            verbindungen: "zugangsdaten", discord: "zugangsdaten", battlenet: "zugangsdaten", anthropic: "zugangsdaten", warcraftlogs: "zugangsdaten", lootsync: "zugangsdaten",
            spielversion: "spielversionen",
        });
        for (const [from, to] of Object.entries(LEGACY_SECTIONS)) {
            expect({ from, exists: ids().includes(to), resolved: resolveSection(from, SETTINGS_SECTIONS) }).toEqual({ from, exists: true, resolved: to });
        }
        // no old id may shadow a current one
        for (const id of ids()) expect(LEGACY_SECTIONS[id]).toBeUndefined();
    });

    it("lets the url carry the current and the old ids", () => {
        expect([...SECTION_PARAM_IDS].sort()).toEqual([...ids(), ...Object.keys(LEGACY_SECTIONS)].sort());
    });
});

describe("two pages: Server-Einstellungen and Bot & Verbund (#957, #1169)", () => {
    it("keeps the two paths", () => {
        expect(SCOPE_PATH).toEqual({ server: "/settings", all: "/settings/all" });
    });

    it("lets each page's url carry its own ids and the old ones that lead there", () => {
        expect(sectionParamIds("server").sort()).toEqual([
            "zugang", "kategorien", "kanaele", "auftritt", "version", "quellen",
            "berechtigungen", "raids", "logs", "recruitment", "twitch", "versionlinks", "topitems", "loot", "raidsheets", "raidhelper", "raidchars", "kategorieversion",
        ].sort());
        expect(sectionParamIds("all").sort()).toEqual([
            "verbund", "vollAdmins", "zugangsdaten", "spielversionen", "addons",
            "discordserver", "serverplans", "verbindungen", "discord", "battlenet", "anthropic", "warcraftlogs", "lootsync", "spielversion",
        ].sort());
    });

    it("sends a link to the page that holds the section now", () => {
        expect(sectionElsewhere("discordserver", "server")).toBe("all");
        expect(sectionElsewhere("serverplans", "server")).toBe("all");
        expect(sectionElsewhere("battlenet", "server")).toBe("all");
        expect(sectionElsewhere("spielversionen", "server")).toBe("all");
        expect(sectionElsewhere("kanaele", "all")).toBe("server");
        expect(sectionElsewhere("raidchars", "all")).toBe("server");
        expect(sectionElsewhere("loot", "all")).toBe("server");
        expect(sectionElsewhere("twitch", "server")).toBeNull();
        expect(sectionElsewhere("verbund", "all")).toBeNull();
        expect(sectionElsewhere("gibtsnicht", "server")).toBeNull();
        expect(sectionElsewhere(null, "server")).toBeNull();
    });

    it("sends the old reminders tab of the server list to Kategorien", () => {
        expect(legacyTabTarget("discordserver", "reminders")).toBe("/settings?section=kategorien");
        expect(legacyTabTarget("verbund", "reminders")).toBe("/settings?section=kategorien");
        expect(legacyTabTarget(null, "reminders")).toBe("/settings?section=kategorien");
        expect(legacyTabTarget("discordserver", "links")).toBeNull();
        expect(legacyTabTarget("addons", "reminders")).toBeNull();
        expect(legacyTabTarget("discordserver", null)).toBeNull();
    });
});

describe("the save bar", () => {
    it("leaves out the sections that save themselves", () => {
        for (const id of ["version", "quellen", "verbund", "zugangsdaten", "addons"]) {
            expect({ id, standalone: byId(id)?.standalone, inForm: savesWithForm(id) }).toEqual({ id, standalone: true, inForm: false });
        }
        for (const id of ["zugang", "kategorien", "kanaele", "auftritt", "vollAdmins", "spielversionen"]) {
            expect({ id, inForm: savesWithForm(id) }).toEqual({ id, inForm: true });
        }
        expect(savesWithForm("gibtsnicht")).toBe(false);
    });
});
