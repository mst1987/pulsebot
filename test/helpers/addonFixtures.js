// An explicit addon list for the tests of the download page and the Discord
// centre: two own addons without CurseForge (the sample LevelHelper and
// ProfessionKit, no defaults any more since Dec 2026), the two Pulse addons with
// CurseForge and the orga-only EventHelper Sync from the defaults. The tests read
// behaviour (private repo, no release yet, CurseForge button, orga-only) off this
// list, so it stays fixed when the defaults change; addonConfig.test.js checks
// the defaults themselves.
const { defaultAddons } = require("../../src/services/addons/addonConfig");

const sample = (id, name, description) => ({
    id,
    name,
    description,
    repo: `mst1987/${id}`,
    private: true,
    assets: [`${name}-*.zip`],
    versions: ["forever"],
    install: "",
    icon: "inv_misc_map02",
    enabled: true,
    orgaOnly: false,
    curseforge: "",
});

/** A fresh copy of the fixture list, in the order of the page. */
function sampleAddons() {
    const fromDefaults = (id) => defaultAddons().find((a) => a.id === id);
    return [
        sample("levelhelper", "LevelHelper", "Leveling-Helfer für WoW Forever: solo oder im Duo, mit oder ohne RestedXP."),
        sample("professionkit", "ProfessionKit", "Berufe-Guide: zeigt den günstigsten Weg zum nächsten Skillpunkt."),
        fromDefaults("aurakit"),
        fromDefaults("macrohelper"),
        fromDefaults("eventhelper-sync"),
    ];
}

module.exports = { sampleAddons };
