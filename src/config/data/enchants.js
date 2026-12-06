// Which enchants are right for a spec, per game version (utils/gear/enchantCheck.js
// judges by it, for the armory's gear and for a log's).
//
// foreverEnchants.json, researched 04.12.2026 (client 1.60.1.71139):
//   enchants  id -> label de/en. The id is the SpellItemEnchantment one: `enchantment_id`
//             of the armory, `permanentEnchant` of Warcraft Logs (wago.tools, Wowhead tooltips).
//             `icon` (zamimg name) on every recommended enchant, drawn by /gearcheck and the web.
//             Icons: Quelle des Enchants (Item bevorzugt, sonst Zauber), wago.tools + Wowhead Forever, 06.12.2026.
//   specs     "Class-Spec" -> { source, slots: { SLOT: { best, ok, later } } }. `best` and `ok` from
//             the Wowhead guide of the spec, Method.gg beside it (and alone where Wowhead has
//             only a levelling page). `later` = named, but not to be had yet; worn it counts as best.
// By hand, because a guide had a gap: head and legs of the rogues, neck and held off hand of
// some healers, from the guides of specs with the same stats. Left out: enchants from Zul'Gurub
// and Naxxramas (not open in Forever) as a recommendation, and the steps for levelling.
const forever = require("./foreverEnchants.json");

const TABLES = { forever };

/** A version's enchant data, null without any: then no enchant is judged. */
function enchantTable(versionId) {
    return Object.prototype.hasOwnProperty.call(TABLES, String(versionId || "")) ? TABLES[versionId] : null;
}

module.exports = { enchantTable };
