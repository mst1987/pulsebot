// A version's consumables for the log check, where they are not TBC's (those sit in claData.js
// and logcheckTables.js): utils/logcheck/consumables/ reads them through the version's rule set.
//
// foreverConsumables.json, researched 04.12.2026 (client 1.60.1):
//   auras    aura id -> kind flask | elixir | food, name de/en, `stat` what an elixir raises
//            (elixirs stack in Forever, of one stat only the strongest counts). Ids from
//            Wowhead and foreverdb. Foods share their "Well Fed" aura, the name is one of them.
//   specs    "Class-Spec" -> the flask and the food its guides name (Wowhead, Method.gg), as aura ids.
//            Only where every id is in a guide; discipline priests have nothing (no guide).
//            Rogues (11.12.2026): Method.gg's Flask of Natural Accuracy and Grilled Squid best, the
//            other natural flasks and the Flask of the Titans ok (real raid logs show rogues with
//            Titans; the natural flasks give their 2 % only in Hyjal and the Barrow Deeps).
//   potions  cast id -> group combat | mana | healing | protection (rows like POTION_TYPES). In
//            Forever logs a potion's cast id is its aura id (checked in a guild report 11.12.2026).
//   lastsMs  (on an aura) how long it runs; the analyzer rebuilds such an aura from its buff
//            events (stackingConsumables.bandsFromEvents). Set on the four natural flasks
//            (1293740 Accuracy, 1293741 Aggression, 1293742 Precision, 1293743 Swiftness; items
//            274273-274276, 2 h, nether.wowhead.com/forever tooltips, 21.12.2026): Precision (the
//            2 % expertise flask) is missing from combatantinfo, so WCL's buffs table has no band
//            for it in the boss fights; three guild reports show only its refresh or removal.
//   weapon   temporary weapon enchant id (combatantinfo) -> item id of foreverRaidPrep.json, to name
//            the stone or oil. Item -> spell from Wowhead Forever, spell -> enchant from the same
//            guild logs (21.12.2026): 2506 Elemental Sharpening Stone (18262, spell 22756), 1643 Dense
//            Sharpening Stone (12404), 1703 Dense Weightstone (12643), 2625 Lesser Mana Oil (20747),
//            2627 Wizard Oil (20750). Not mapped: 2626 Lesser Wizard Oil (20746, not a prep item),
//            the brilliant oils (no enchant seen), 25 (Ret/Enh, likely Windfury), poisons.
// Checked against nine guild reports on forever.warcraftlogs.com, 11.12.2026: every elixir, flask
// and food aura worn there is named (names from Wowhead Forever de/en; WCL shows some under their
// Classic name). Not counted: "Well Fed XP Boost" (1243969) is no food buff.
// Left out on purpose: elixirs and weapon enhancements per spec (the guides differ too much to
// call one wrong), the flask of petrification (a minute's emergency button), world buffs (a raid
// removes them), and foods whose "Well Fed" aura is not known (the feasts, Sunrise Omelette,
// Filet o' Flank, Blessed Sunfruit) - with them the food rule of every spec that names one.
const forever = require("./foreverConsumables.json");

const TABLES = { forever };

/** A version's consumables, null without any of their own. */
function consumableTable(versionId) {
    return Object.prototype.hasOwnProperty.call(TABLES, String(versionId || "")) ? TABLES[versionId] : null;
}

module.exports = { consumableTable };
