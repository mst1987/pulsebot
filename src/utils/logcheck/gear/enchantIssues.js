// The enchants of a log's gear in a version with an enchant table per spec
// (Forever): utils/gear/enchantCheck.js judges, this turns the judgement into the
// log check's issues and the armory's enchant line. A log names the slot by its
// index and the enchant by `permanentEnchant`; what kind of weapon it is, it does
// not say, so the kind stays open - except a main hand beside a filled off hand,
// which is a one-hander.
const { checkEnchant, enchantInfo } = require("../../gear/enchantCheck");
const { specKeyOf } = require("./specKey");

/** WCL gear slot -> slot name of the enchant table. Shirt (3) and tabard (18) carry none. */
const SLOT_NAMES = {
    0: "HEAD", 1: "NECK", 2: "SHOULDER", 4: "CHEST", 5: "WAIST", 6: "LEGS", 7: "FEET", 8: "WRIST", 9: "HANDS",
    10: "FINGER_1", 11: "FINGER_2", 12: "TRINKET_1", 13: "TRINKET_2", 14: "BACK", 15: "MAIN_HAND", 16: "OFF_HAND", 17: "RANGED",
};

const filled = (gear, slot) => (gear || []).some((g) => g && Number(g.slot) === slot && Number(g.id) > 0);

function judge(table, player, item) {
    const slot = SLOT_NAMES[Number(item.slot)] || "";
    return checkEnchant(
        table,
        { slot, kind: slot === "MAIN_HAND" && filled(player.gear, 16) ? "oneHand" : "", enchantId: item.permanentEnchant },
        { classId: player.type, specKey: specKeyOf(table, player) }
    );
}

function betterLabel(table, better) {
    const info = better.length ? enchantInfo(table, better[0]) : null;
    return info ? `besser: ${info.label}` : "nicht die beste für diesen Spec";
}

/** The issue of one item, or null: {kind, label, severity} like gearIssues.js makes them. */
function enchantIssue(table, player, item) {
    const r = judge(table, player, item);
    if (r.status === "missing") return { kind: "noEnchant", label: "keine Verzauberung", severity: r.extra ? "medium" : "high" };
    if (r.status === "weak") return { kind: "badEnchant", label: betterLabel(table, r.better), severity: "medium" };
    return null;
}

/** The armory's enchant line of one item: {status: na | missing | bad | ok, enchantId, reason}. */
function armoryEnchant(table, player, item) {
    const r = judge(table, player, item);
    if (r.status === "missing") return { status: "missing", enchantId: null, reason: "" };
    if (r.status === "weak") return { status: "bad", enchantId: r.enchantId, reason: betterLabel(table, r.better) };
    if (r.status === "na") return { status: "na", enchantId: r.enchantId || null, reason: "" };
    return { status: "ok", enchantId: r.enchantId, reason: "" };
}

module.exports = { enchantIssue, armoryEnchant, SLOT_NAMES };
