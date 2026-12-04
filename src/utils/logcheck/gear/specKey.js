// The "Class-Spec" key a version's per-spec tables use (config/data/enchants.js,
// config/data/consumables.js), from a Warcraft Logs player entry: its `icon` is
// "Warrior-Fury". "" when the icon names only the class or a spec the table does
// not have - then nothing is judged by spec.
function specKeyOf(table, player) {
    const key = String((player && player.icon) || "");
    return table && table.specs && Object.prototype.hasOwnProperty.call(table.specs, key) ? key : "";
}

module.exports = { specKeyOf };
