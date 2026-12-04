// Which boss debuffs a raid can bring, and the specs that bring them — for the
// setup editor's overview (what is there, what is missing), not for the log
// analysis and not for the proposal: nobody is placed because of a debuff.
//
// Like buffs.js this maintains nothing twice: names and icons come from
// config/data/raidDebuffs.js. Added here is only which of them a raid leader
// looks at while setting up, which are the same thing from two classes, and the
// specs where a talent brings it.

const { DEBUFFS } = require("../data/raidDebuffs");

// In the order they are shown: armour, spell damage, physical damage,
// judgements, mitigation. `from` lists the log entries one line stands for —
// Sunder and Expose overwrite each other, so one of them is enough; such a line has
// a short name of its own, as has the one the log calls by its aura.
// `specs`: the spec ids where a talent brings it; none = every spec of the class.
const SETUP_DEBUFFS = [
    { key: "armor", from: ["sunder", "expose"], label: "Rüstung zerreißen / schwächen", labelEn: "Sunder / Expose Armor" },
    { key: "faerieFire", from: ["ff"] },
    { key: "coe", from: ["coe"] },
    { key: "cos", from: ["cos"] },
    { key: "recklessness", from: ["recklessness"] },
    { key: "misery", from: ["misery"], specs: ["Shadow"] },
    { key: "shadowWeaving", from: ["shadowWeaving"], specs: ["Shadow"] },
    { key: "isb", from: ["isb"], specs: ["Destruction"], label: "Verbesserter Schattenblitz" },
    { key: "impScorch", from: ["impScorch"], specs: ["Fire"] },
    { key: "wintersChill", from: ["wintersChill"], specs: ["Frost"] },
    { key: "huntersMark", from: ["huntersMark"] },
    { key: "exposeWeakness", from: ["exposeWeakness"], specs: ["Survival"] },
    { key: "bloodFrenzy", from: ["bloodFrenzy"], specs: ["Arms"] },
    { key: "mangle", from: ["mangle"], specs: ["Feral", "Guardian"] },
    { key: "jow", from: ["jow"] },
    { key: "jol", from: ["jol"] },
    { key: "joc", from: ["joc"] },
    { key: "demoralize", from: ["demoShout", "demoRoar"], label: "Demoralisierender Ruf / Gebrüll", labelEn: "Demoralizing Shout / Roar" },
    { key: "thunderClap", from: ["thunderClap"] },
    { key: "insectSwarm", from: ["insectSwarm"], specs: ["Balance"] },
];

const BY_KEY = new Map(DEBUFFS.map((d) => [d.key, d]));

/**
 * The boss debuffs of a rule set.
 *
 * @param {object[]} classes  buildClasses() output of the version
 * @param {{ exclude?: string[], specs?: Object<string, string[]>, looks?: Object<string, { label?: string, icon?: string }> }} [options]
 *   `exclude`: keys the version does not have. `specs`: spec ids per key where the
 *   talent sits in another tree than in TBC. `looks`: the name or icon where the
 *   version's client has another one.
 * @returns {{ key: string, label: string, labelEn: string, icon: string, providers: string[] }[]}
 */
function buildDebuffs(classes, { exclude = [], specs: trees = {}, looks = {} } = {}) {
    const specs = classes.flatMap((c) => c.specs);
    return SETUP_DEBUFFS
        .filter((d) => !exclude.includes(d.key))
        .map((d) => {
            const entries = d.from.map((key) => BY_KEY.get(key));
            const classIds = entries.map((e) => e.provider);
            const only = trees[d.key] || d.specs;
            return {
                key: d.key,
                label: d.label || entries[0].label,
                labelEn: d.labelEn || entries[0].name,
                icon: entries[0].icon,
                providers: specs
                    .filter((s) => classIds.includes(s.classId) && (!only || only.includes(s.id)))
                    .map((s) => s.key),
                ...looks[d.key],
            };
        });
}

module.exports = { buildDebuffs, SETUP_DEBUFFS };
