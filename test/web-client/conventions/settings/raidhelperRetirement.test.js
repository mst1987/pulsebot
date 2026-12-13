// Umstieg von Raid-Helper (#291) in Server-Einstellungen → Quellen: the card's
// structure checked on the source — a compact line per item with the rest in
// tooltips, the switch only for full admins, the import as a dry run first,
// and the category list saying which categories still use Raid-Helper. The
// rules (lib/settings/raidhelperRetirement.ts) run in Vitest
// (src/web-client/src/lib/settings/__tests__/raidhelperRetirement.test.ts).
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "..", "..", "..", "src", "web-client", "src");
const read = (...parts) => fs.readFileSync(path.join(CLIENT, ...parts), "utf8").replace(/\r\n/g, "\n");

describe("the profile's suggestion from Raid-Helper", () => {
    it("prefills only the manual way and says where it came from", () => {
        const dialog = read("components", "character", "AddCharacterDialog.tsx");
        expect(dialog).toContain("if (way === \"manual\") applySuggestion(firstVersion);");
        expect(dialog).toContain("t(\"profile.add.fromRaidhelper\")");
        expect(require("../../clientSource").dictionary("de")["profile.add.fromRaidhelper"]).toBe("aus Raid-Helper");
        // #543: per game version — the dialog asks for the suggestion of the version it adds to
        expect(read("pages", "profile", "ProfilePage.tsx")).toContain("suggestionFor={(versionId) => specSuggestion(");
    });
});

describe("the card on the page", () => {
    const card = read("pages", "settings", "connections", "SettingsRaidhelperRetirement.tsx");
    const section = read("pages", "settings", "connections", "SettingsRaidhelperServer.tsx");
    const sections = read("lib", "settings", "settingsSections.ts");

    // #927/#1169: per server, in Server-Einstellungen > Quellen (the Raid-Helper part for full admins only),
    // shown while Raid-Helper is on there
    it("sits in the per-server Raid-Helper part of Quellen, for full admins only", () => {
        expect(sections).toContain("{ id: \"quellen\", group: \"server\", navGroup: \"game\", icon: \"raidHelper\", standalone: true }");
        expect(read("pages", "settings", "SettingsPage.tsx")).toMatch(/case "quellen":[\s\S]*?\{data\.canManageAccess && \(\s*<RaidhelperServerSection/);
        expect(section).toContain("{current.enabled && <RaidhelperRetirementCard key={`ret-${round}`} />}");
        expect(read("pages", "settings", "connections", "SettingsConnections.tsx")).not.toContain("<RaidhelperRetirementCard");
    });

    it("is one line per item with the explanation in the label's tooltip, not in a paragraph", () => {
        expect(card).toContain("data-tip-sub={itemTip(item)}");
        expect(card).not.toMatch(/<p[\s>]/);
    });

    it("asks before switching and runs the import as a dry run first", () => {
        expect(card).toMatch(/await ask\(off \?/);
        expect(card).toContain("disabled={busy || !canStore}");
        expect(card).toContain("result.dryRun && result.summary.events > 0");
    });

    it("shows the categories still on Raid-Helper in the category list's head", () => {
        const matrix = read("pages", "settings", "categories", "CategoryMatrix.tsx");
        // the open card's tabs (CategoryDetail.tsx) pick the source with the same default
        const detail = read("pages", "settings", "categories", "CategoryDetail.tsx");
        expect(matrix).toContain("tParts(\"settings.categories.stillRh\", { count: stillRaidhelper.length })");
        expect(require("../../clientSource").dictionary("de")["settings.categories.stillRh"]).toBe("{count} noch Raid-Helper");
        expect(matrix).toContain("categorySignupSource[r.id] || signupSourceDefault");
        expect(detail).toContain("(s.categorySignupSource || {})[cat.id] || s.signupSourceDefault");
        expect(matrix + detail).not.toContain("categorySignupSource[cat.id] || \"raidhelper\"");
    });
});
