// The enchants of a log's gear in a version with an enchant table per spec
// (Forever): utils/gear/enchantCheck.js judges, this turns the judgement into the
// log check's issues and the armory's enchant line. A log names the slot by its
// index and the enchant by `permanentEnchant`; what kind of item is in the hands, it
// does not say. A main hand beside a filled off hand is a one-hander, else it stays
// open. The off hand is told by its icon (weapon, shield or held item): each has
// enchants of its own, so one that cannot be told is never called weak.
const { checkEnchant, enchantInfo } = require("../../gear/enchantCheck");
const { specKeyOf } = require("./specKey");

/** WCL gear slot -> slot name of the enchant table. Shirt (3) and tabard (18) carry none. */
const SLOT_NAMES = {
    0: "HEAD", 1: "NECK", 2: "SHOULDER", 4: "CHEST", 5: "WAIST", 6: "LEGS", 7: "FEET", 8: "WRIST", 9: "HANDS",
    10: "FINGER_1", 11: "FINGER_2", 12: "TRINKET_1", 13: "TRINKET_2", 14: "BACK", 15: "MAIN_HAND", 16: "OFF_HAND", 17: "RANGED",
};

const filled = (gear, slot) => (gear || []).some((g) => g && Number(g.slot) === slot && Number(g.id) > 0);

/** Off-hand kind by icon, first match wins; fist weapons and bone daggers wear "misc" icons as well, so those stay open. */
const OFF_HAND_ICONS = [
    [/^inv_misc_(monster|bone)/, ""],
    [/^inv_shield_/, "shield"],
    [/^inv_(sword|axe|throwingaxe|mace|hammer|knife|weapon)_/, "offWeapon"],
    [/^inv_offhand_|_misc_/, "held"],
];

function offHandKind(icon) {
    const name = String(icon || "").toLowerCase();
    const hit = OFF_HAND_ICONS.find(([pattern]) => pattern.test(name));
    return hit ? hit[1] : "";
}

function judge(table, player, item) {
    const slot = SLOT_NAMES[Number(item.slot)] || "";
    const who = { classId: player.type, specKey: specKeyOf(table, player) };
    const check = (kind) => checkEnchant(table, { slot, kind, enchantId: item.permanentEnchant }, who);
    if (slot === "OFF_HAND") {
        const kind = offHandKind(item.icon);
        const r = check(kind);
        return !kind && r.status === "weak" ? { ...r, status: "na", better: [] } : r;
    }
    if (slot !== "MAIN_HAND") return check("");
    if (filled(player.gear, 16)) return check("oneHand");
    const r = check("");
    // one-hander or two-hander: a better one is only named where it is the same for both
    const first = new Set(["oneHand", "twoHand"].map((kind) => check(kind).better[0]).filter(Boolean));
    return first.size > 1 ? { ...r, better: [] } : r;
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

/**
 * The armory's enchant line of one item: {status: na | missing | bad | ok, enchantId, reason}, for a
 * gap with `better`, the id of the enchant to take (left out where that is not one for sure).
 */
function armoryEnchant(table, player, item) {
    const r = judge(table, player, item);
    const better = r.better.length ? { better: r.better[0] } : {};
    if (r.status === "missing") return { status: "missing", enchantId: null, reason: "", ...better };
    if (r.status === "weak") return { status: "bad", enchantId: r.enchantId, reason: betterLabel(table, r.better), ...better };
    if (r.status === "na") return { status: "na", enchantId: r.enchantId || null, reason: "" };
    return { status: "ok", enchantId: r.enchantId, reason: "" };
}

module.exports = { enchantIssue, armoryEnchant, SLOT_NAMES };
