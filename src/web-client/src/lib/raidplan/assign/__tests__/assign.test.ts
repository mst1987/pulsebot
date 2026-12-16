// The assignments' client logic (lib/raidplan/assign/assign.ts): resolving references, the multi-select edits,
// which types a board offers, suggestions merged in, the map lines.
import { describe, expect, it } from "vitest";
import * as lib from "../assign";
import { autoPlaces, deriveAuto } from "../autoPlace";
import { inLang } from "../../../../test/i18n";
import deBoard from "../../../../i18n/locales/de/raidBoard.json";
import enBoard from "../../../../i18n/locales/en/raidBoard.json";

const player = (userId, character, classId = "Priest", group = 1) => ({ userId, character, classId, className: "", classColor: "", spec: "", specLabel: "", role: "healer", iconUrl: "", group });
const slot = (kind, n, userId = "", x = 0.1, y = 0.1, extra = {}) => ({ id: `${kind}${n}`, kind, n, userId, x, y, label: "", ...extra });
const board = (extra = {}) => ({ tokens: [], slots: [], marks: [], icons: [], zones: [], lines: [], texts: [], targets: [], assignments: [], notes: "", profileId: "", mapOpacity: 1, objectScale: 1, ...extra });
const ctxOf = (slots, list) => ({ slots, players: new Map(list.map((p) => [p.userId, p])) });

describe("resolving references", () => {
    const ctx = ctxOf([slot("healer", 2, "u1"), slot("tank", 1)], [player("u1", "Heilbert"), player("u2", "Bolzen", "Hunter", 3)]);
    it("a slot placeholder resolves to whoever stands in it, or stays a named open place", () => {
        const filled = lib.resolveAssignee("slot:healer:2", ctx);
        expect(filled).toMatchObject({ kind: "slot", label: "Heiler 2", open: false });
        expect(filled.player.character).toBe("Heilbert");
        expect(lib.resolveAssignee("slot:tank:1", ctx)).toMatchObject({ open: true, player: null, label: "Tank 1" });
        expect(lib.resolveAssignee("slot:tank:9", ctx).open).toBe(true);
    });
    it("a raider, a group, a mark and text", async () => {
        expect(lib.resolveAssignee("user:u2", ctx).player.character).toBe("Bolzen");
        expect(lib.resolveAssignee("user:zzz", ctx)).toMatchObject({ label: "?", open: true });
        expect(lib.resolveTarget({ kind: "group", ref: "3" }, ctx)).toMatchObject({ kind: "group", group: 3, label: "Gruppe 3" });
        expect(lib.resolveTarget({ kind: "mark", ref: "skull" }, ctx)).toMatchObject({ kind: "mark", mark: "skull" });
        expect(lib.resolveTarget({ kind: "text", ref: "Fear" }, ctx).label).toBe("Fear");
        expect(lib.resolveTarget({ kind: "slot", ref: "healer:2" }, ctx).player.character).toBe("Heilbert");
        expect(await inLang("en", () => lib.resolveTarget({ kind: "group", ref: "2" }, ctx).label)).toBe("Group 2");
    });
});

describe("types per area", () => {
    it("which area a boss entry is: the whole raid, the trash or a boss", () => {
        expect(lib.scopeOf({ general: true })).toBe("general");
        expect(lib.scopeOf({ trash: true })).toBe("trash");
        expect(lib.scopeOf({})).toBe("boss");
    });
    it("every type has an icon; the class filter fits the type and never rules anybody out for heal", () => {
        for (const type of Object.keys(lib.ASSIGN_META)) expect(lib.ASSIGN_META[type].icon).toMatch(/^[a-z0-9_]+$/);
        expect(lib.fitsType("md", player("h", "H", "Hunter"))).toBe(true);
        expect(lib.fitsType("md", player("m", "M", "Mage"))).toBe(false);
        expect(lib.fitsType("kick", player("r", "R", "Rogue"))).toBe(true);
        expect(lib.fitsType("ss", player("w", "W", "Warlock"))).toBe(true);
        expect(lib.fitsType("fearward", player("p", "P", "Priest"))).toBe(true);
        expect(lib.fitsType("heal", player("m", "M", "Mage"))).toBe(true);
    });
    it("slot choices are unique and in role order", () => {
        const c = lib.slotChoices([slot("healer", 2), slot("tank", 1), slot("healer", 1), slot("healer", 1), slot("group", 1), slot("label", 1)]);
        expect(c.map((x) => x.ref)).toEqual(["tank:1", "healer:1", "healer:2"]);
    });
});

describe("cards", () => {
    const row = (type) => ({ id: type, type, title: "", assignees: [], targets: [], note: "", suggested: false });
    it("every area has its default cards even when empty, in a fixed order", () => {
        expect(lib.cardTypes("boss", [], [], false, [])).toEqual(["tank", "heal"]);
        expect(lib.cardTypes("trash", [], [], false, [])).toEqual(["trashtank", "heal"]);
        expect(lib.cardTypes("general", [], [], false, [])).toEqual(["ss", "blessing", "totem", "curse", "debuff", "thunderclap", "demoshout"]);
        // a hidden default card stays hidden (the Seelenstein card of #536 like the others)
        expect(lib.cardTypes("general", [], [], false, ["ss", "debuff"])).toEqual(["blessing", "totem", "curse", "thunderclap", "demoshout"]);
    });
    it("a type with a row and a card added by hand appear, in the fixed order whatever the order of the rows", () => {
        expect(lib.cardTypes("boss", [row("cc"), row("kick"), row("heal")], ["md"], false, [])).toEqual(["tank", "heal", "kick", "md", "cc"]);
        expect(lib.cardTypes("boss", [row("other")], [], false, [])).toEqual(["tank", "heal", "other"]);
    });
    it("takes the class list from the catalog's rule set, the nine of every version without", () => {
        expect(lib.classIdsOf({ classes: ["Warrior", "Mage"] })).toEqual(["Warrior", "Mage"]);
        expect(lib.classIdsOf(null)).toBe(lib.CLASS_IDS);
        expect(lib.classIdsOf({ classes: [] })).toBe(lib.CLASS_IDS);
    });
    it("the read view shows only cards with content, in the same order", () => {
        expect(lib.cardTypes("boss", [], [], true, [])).toEqual([]);
        expect(lib.cardTypes("boss", [row("kick"), row("tank")], ["md"], true, [])).toEqual(["tank", "kick"]);
    });
    it("offers to add the area's other types, and a row of a card has the card's type", () => {
        expect(lib.addableCards("boss", ["tank", "heal"])).toEqual(["kick", "md", "ss", "brez", "fearward", "special", "dispel", "cc", "buff", "debuff", "other"]);
        expect(lib.addableCards("general", ["ss", "blessing", "totem", "curse", "debuff", "thunderclap", "demoshout"])).toEqual(["brez", "fearward", "buff", "aura", "other"]);
        // only the types the plan's game version has (the catalog carries them, #751): no Misdirection card in a Forever plan
        expect(lib.addableCards("boss", ["tank", "heal"], ["tank", "heal", "kick", "ss"])).toEqual(["kick", "ss"]);
        expect(lib.addableCards("boss", ["tank", "heal"], undefined)).toContain("md");
        const r = lib.addRowOfType(board(), "tank");
        expect(r.board.assignments[0].type).toBe("tank");
        expect(lib.rowsOfType([row("tank"), row("heal"), row("tank")], "tank")).toHaveLength(2);
    });
});

describe("editing rows", () => {
    it("adds, edits, removes; several healers on one target and one healer on several targets", () => {
        let r = lib.addAssignment(board(), "heal");
        const id = r.id;
        let b = r.board;
        expect(b.assignments[0]).toMatchObject({ type: "heal", assignees: [], targets: [], suggested: false });
        b = lib.toggleAssignee(b, id, "slot:healer:1");
        b = lib.toggleAssignee(b, id, "slot:healer:2");
        b = lib.toggleTarget(b, id, { kind: "slot", ref: "tank:1" });
        b = lib.toggleTarget(b, id, { kind: "group", ref: "3" });
        b = lib.toggleTarget(b, id, { kind: "mark", ref: "skull" });
        expect(b.assignments[0].assignees).toEqual(["slot:healer:1", "slot:healer:2"]);
        expect(b.assignments[0].targets).toHaveLength(3);
        b = lib.toggleAssignee(b, id, "slot:healer:1");
        b = lib.toggleTarget(b, id, { kind: "group", ref: "3" });
        expect(b.assignments[0].assignees).toEqual(["slot:healer:2"]);
        expect(b.assignments[0].targets.map((t) => t.kind)).toEqual(["slot", "mark"]);
        r = lib.addAssignment(b, "kick");
        expect(r.board.assignments).toHaveLength(2);
        expect(lib.removeAssignment(r.board, id).assignments.map((a) => a.type)).toEqual(["kick"]);
        expect(lib.toggleAssignee(board(), "nope", "slot:tank:1").assignments).toEqual([]);
    });
    it("the kick rotation can be reordered", () => {
        let b = board({ assignments: [{ id: "k", type: "kick", assignees: ["user:a", "user:b", "user:c"], targets: [], note: "", suggested: false }] });
        b = lib.moveAssignee(b, "k", "user:c", -1);
        expect(b.assignments[0].assignees).toEqual(["user:a", "user:c", "user:b"]);
        expect(lib.moveAssignee(b, "k", "user:a", -1)).toBe(b);
        expect(lib.moveAssignee(b, "k", "user:b", 1)).toBe(b);
    });
    it("an edit by hand clears the suggestion flag", () => {
        const b = board({ assignments: [{ id: "s", type: "heal", assignees: [], targets: [], note: "", suggested: true }] });
        expect(lib.patchAssignment(b, "s", { note: "x" }).assignments[0].suggested).toBe(false);
        expect(lib.toggleTarget(b, "s", { kind: "group", ref: "1" }).assignments[0].suggested).toBe(false);
    });
    it("suggestions replace the earlier suggestions of their type and keep rows made by hand", () => {
        const hand = { id: "h", type: "heal", assignees: ["slot:healer:9"], targets: [], note: "", suggested: false };
        const old = { id: "o", type: "heal", assignees: [], targets: [], note: "", suggested: true };
        const other = { id: "k", type: "kick", assignees: [], targets: [], note: "", suggested: true };
        const fresh = { id: "n", type: "heal", assignees: ["slot:healer:1"], targets: [], note: "", suggested: false };
        const b = lib.applySuggestions(board({ assignments: [hand, old, other] }), "heal", [fresh]);
        expect(b.assignments.map((a) => a.id)).toEqual(["h", "k", "n"]);
        expect(b.assignments[2].suggested).toBe(true);
    });
});

describe("lines on the map", () => {
    it("connect a healer to what it heals when both ends are on the board", () => {
        const b = board({
            slots: [slot("healer", 1, "", 0.2, 0.2), slot("tank", 1, "", 0.5, 0.5), slot("group", 3, "", 0.8, 0.8)],
            marks: [{ id: "m", mark: "skull", x: 0.9, y: 0.1 }],
            assignments: [
                { id: "a", type: "heal", assignees: ["slot:healer:1"], targets: [{ kind: "slot", ref: "tank:1" }, { kind: "group", ref: "3" }, { kind: "mark", ref: "skull" }, { kind: "text", ref: "x" }, { kind: "slot", ref: "tank:7" }], note: "", suggested: false },
                { id: "k", type: "kick", assignees: ["slot:healer:1"], targets: [{ kind: "slot", ref: "tank:1" }], note: "", suggested: false },
            ],
        });
        const l = lib.assignmentLinks(b);
        expect(l.map((k) => [k.x1, k.y1, k.x2, k.y2])).toEqual([[0.2, 0.2, 0.5, 0.5], [0.2, 0.2, 0.8, 0.8], [0.2, 0.2, 0.9, 0.1], [0.2, 0.2, 0.5, 0.5]]);
        // every row type draws, each line carries its row's type (#507: before only the heal rows had lines)
        expect(l.map((k) => k.type)).toEqual(["heal", "heal", "heal", "kick"]);
    });
    it("colours a line by the class of its row type; an unknown type is 'other'", () => {
        expect(lib.linkClass("heal")).toBe("rp-link--heal");
        expect(lib.linkClass("tank")).toBe("rp-link--tank");
        expect(lib.linkClass("kick")).toBe("rp-link--kick");
        expect(lib.linkClass("nonsense")).toBe("rp-link--other");
        for (const type of Object.keys(lib.ASSIGN_META)) expect(lib.LINE_TYPES).toContain(type);
    });
    it("reaches the raiders and mobs the auto placement put on the map (#507): heal -> tank, tank -> his mob, kick -> mob", () => {
        const b = board({
            slots: [slot("tank", 1, "t1", 0.1, 0.1, { placed: false }), slot("tank", 2, "t2", 0.1, 0.1, { placed: false }), slot("healer", 1, "h1", 0.1, 0.1, { placed: false })],
            assignments: [
                { id: "tk", type: "tank", assignees: ["slot:tank:1", "slot:tank:2"], targets: [{ kind: "mob", ref: "b:boss" }, { kind: "mob", ref: "m:add", n: 1 }], note: "", suggested: false },
                { id: "hl", type: "heal", assignees: ["slot:healer:1"], targets: [{ kind: "slot", ref: "tank:1" }], note: "", suggested: false, onMap: true },
                { id: "kk", type: "kick", assignees: ["user:k1"], targets: [{ kind: "mob", ref: "b:boss" }, { kind: "text", ref: "Kick" }], note: "", suggested: false, onMap: true },
            ],
        });
        // without what the auto placement drew nothing stands on the map: no line (what the board showed before the fix)
        expect(lib.assignmentLinks(b)).toEqual([]);
        const plan = deriveAuto(b.assignments, b, { template: false, roster: [] });
        const at = (key) => { const t = plan.tanks.find((x) => x.key === key); return [t.x, t.y]; };
        const mob = (ref) => { const m = plan.mobs.find((x) => x.ref === ref); return [m.x, m.y]; };
        const l = lib.assignmentLinks({ ...b, places: autoPlaces(plan) }, ["h1"], plan);
        expect(l.map((k) => k.type)).toEqual(["tank", "tank", "heal", "kick"]);
        // the n-th tank goes to the n-th mob of the row only
        expect([l[0].x1, l[0].y1, l[0].x2, l[0].y2]).toEqual([...at("t:tk:1"), ...mob("b:boss")]);
        expect([l[1].x1, l[1].y1, l[1].x2, l[1].y2]).toEqual([...at("t:tk:2"), ...mob("m:add")]);
        expect([l[2].x1, l[2].y1, l[2].x2, l[2].y2]).toEqual([...at("t:hl:1"), ...at("t:tk:1")]);
        expect([l[3].x1, l[3].y1, l[3].x2, l[3].y2]).toEqual([...at("t:kk:1"), ...mob("b:boss")]);
        expect(l.map((k) => !!k.mine)).toEqual([false, false, true, false]);
        expect(new Set(l.map((k) => k.key)).size).toBe(l.length);
    });
    it("a mob target finds its placed icon; a slot in the Besetzung finds its raider's token", () => {
        const b = board({
            slots: [slot("healer", 1, "h1", 0.1, 0.1, { placed: false })],
            tokens: [{ id: "k", userId: "h1", x: 0.3, y: 0.3 }],
            icons: [{ id: "i1", mobId: "m:add", iconKey: "enemy", x: 0.6, y: 0.4, rotation: 0 }, { id: "i2", mobId: "m:add", iconKey: "enemy", x: 0.7, y: 0.4, rotation: 0 }],
            assignments: [
                { id: "c", type: "cc", assignees: ["slot:healer:1"], targets: [{ kind: "mob", ref: "m:add", n: 2 }, { kind: "mob", ref: "m:add", oid: "i1" }, { kind: "mob", ref: "m:gone" }], note: "", suggested: false },
            ],
        });
        expect(lib.assignmentLinks(b).map((k) => [k.x1, k.y1, k.x2, k.y2, k.type])).toEqual([[0.3, 0.3, 0.7, 0.4, "cc"], [0.3, 0.3, 0.6, 0.4, "cc"]]);
    });
    it("a hidden slot has no line and an assignee without a slot on the board has none either", () => {
        const b = board({ slots: [slot("tank", 1, "", 0.5, 0.5)], assignments: [{ id: "a", type: "heal", assignees: ["slot:healer:1", "user:x"], targets: [{ kind: "slot", ref: "tank:1" }], note: "", suggested: false }] });
        expect(lib.assignmentLinks(b)).toEqual([]);
    });
});

describe("raiders tied to the viewer's tasks (linkedUsers)", () => {
    const b = board({
        slots: [slot("tank", 1, "t1", 0.1, 0.1), slot("tank", 2, "t2", 0.2, 0.1), slot("healer", 1, "h1", 0.3, 0.1)],
        assignments: [
            { id: "tk", type: "tank", assignees: ["slot:tank:1", "slot:tank:2"], targets: [{ kind: "mob", ref: "b:boss" }], note: "", suggested: false },
            { id: "hl", type: "heal", assignees: ["slot:healer:1"], targets: [{ kind: "slot", ref: "tank:1" }, { kind: "group", ref: "1" }], note: "", suggested: false },
            { id: "dp", type: "dispel", assignees: ["user:d1"], targets: [{ kind: "player", ref: "x1" }], note: "", suggested: false },
        ],
    });
    it("names the partner of a row, its target, and who targets the viewer - a group names nobody", () => {
        expect(lib.linkedUsers(b, ["t1"]).sort()).toEqual(["h1", "t2"]);
        expect(lib.linkedUsers(b, ["h1"])).toEqual(["t1"]);
        expect(lib.linkedUsers(b, ["x1"])).toEqual(["d1"]);
    });
    it("nobody without a viewer or a task", () => {
        expect(lib.linkedUsers(b, [])).toEqual([]);
        expect(lib.linkedUsers(b, ["zz"])).toEqual([]);
    });
});

describe("wiring and texts", () => {
    it("has every type and picker text in both languages", () => {
        for (const file of [deBoard, enBoard]) {
            const d = file.assign;
            for (const type of Object.keys(lib.ASSIGN_META)) expect(typeof d.type[type]).toBe("string");
            for (const type of lib.SUGGESTABLE) expect(typeof d.suggestType[type]).toBe("string");
            for (const k of ["title", "general", "trash", "add", "suggest", "suggested", "note", "pickSlots", "pickGroups", "pickMarks", "noSuggestion", "empty"]) expect(typeof d[k]).toBe("string");
        }
    });
});

describe("icons of tasks", () => {
    const row = (type, title = "", targets = []) => ({ id: "a", type, title, assignees: [], targets, note: "", suggested: false });
    it("finds the spell icon a task or a text target names, else the icon of the type", () => {
        expect(lib.iconForText("Curse of the Elements")).toBe("spell_shadow_chilltouch");
        expect(lib.iconForText("curse of RECKLESSNESS")).toBe("spell_shadow_unholystrength");
        expect(lib.iconForText("Curse of Doom")).toBe("spell_shadow_auraofdarkness");
        expect(lib.iconForText("Thunder Clap")).toBe("spell_nature_thunderclap");
        expect(lib.iconForText("Demoralizing Shout")).toBe("ability_warrior_warcry");
        expect(lib.iconForText("Counterspell")).toBe("spell_frost_iceshock");
        expect(lib.iconForText("nothing known")).toBe("");
        expect(lib.iconForTask(row("curse", "", [{ kind: "text", ref: "Curse of Doom" }]))).toBe("spell_shadow_auraofdarkness");
        expect(lib.iconForTask(row("kick", "Kick Fear"))).toBe("ability_kick");
        expect(lib.iconForTask(row("other", "Something"))).toBe(lib.ASSIGN_META.other.icon);
        expect(lib.iconForTask(row("heal"))).toBe(lib.ASSIGN_META.heal.icon);
    });
    it("every known icon name is a plain icon file name; the curse and interrupt lists have icons", () => {
        for (const [word, icon] of lib.TEXT_ICONS) { expect(word).toBe(word.toLowerCase()); expect(icon).toMatch(/^[a-z0-9_]+$/); }
        for (const text of [...lib.quickTexts("curse"), ...lib.quickTexts("kick")]) expect(lib.iconForText(text)).not.toBe("");
        expect(lib.quickTexts("heal")).toEqual([]);
    });
});


describe("mobs and spells of the catalog", () => {
    const catalog = {
        mobs: [
            { id: "d:gathios", name: "Gathios the Shatterer", kind: "add", instanceId: "bt", bossKey: "bt/the-illidari-council", icon: "", note: "", source: "default" },
            { id: "d:zerevor", name: "High Nethermancer Zerevor", kind: "add", instanceId: "bt", bossKey: "bt/the-illidari-council", icon: "spell_fire_flamebolt", note: "", source: "default" },
            { id: "d:nightlord", name: "Illidari Nightlord", kind: "trash", instanceId: "bt", bossKey: "", icon: "", note: "", source: "default" },
            { id: "d:infernal", name: "Towering Infernal", kind: "add", instanceId: "hyjal", bossKey: "hyjal/anetheron", icon: "", note: "", source: "default" },
        ],
        spells: [
            { id: "d:curse-of-doom", name: "Curse of Doom", nameEn: "", icon: "spell_shadow_auraofdarkness", type: "curse", classes: ["Warlock"], note: "", source: "default" },
            { id: "d:curse-of-agony", name: "Curse of Agony", nameEn: "", icon: "spell_shadow_curseofsargeras", type: "curse", classes: ["Warlock"], note: "", source: "default" },
            { id: "d:kick", name: "Kick", nameEn: "", icon: "ability_kick", type: "kick", classes: ["Rogue"], note: "", source: "default" },
            { id: "d:counterspell", name: "Counterspell", nameEn: "", icon: "spell_frost_iceshock", type: "kick", classes: ["Mage"], note: "", source: "default" },
        ],
    };
    const noBoard = () => ({ mobs: [] });
    it("tank targets of a boss: the boss first, its catalog adds, then the mobs added by hand, each once", () => {
        const list = lib.sectionMobs("boss", "bt/the-illidari-council", "The Illidari Council", "boss:608", "bt", { mobs: [{ id: "d:infernal", name: "Towering Infernal", icon: "" }, { id: "d:gathios", name: "Gathios the Shatterer", icon: "" }] }, catalog);
        expect(list.map((m) => m.id)).toEqual(["b:bt/the-illidari-council", "d:gathios", "d:zerevor", "d:infernal"]);
        expect(list[0]).toEqual({ id: "b:bt/the-illidari-council", name: "The Illidari Council", icon: "boss:608" });
    });
    it("trash: the trash mobs of the instance, no boss; the whole raid has none", () => {
        expect(lib.sectionMobs("trash", "bt/trash", "Trash", "", "bt", noBoard(), catalog).map((m) => m.id)).toEqual(["d:nightlord"]);
        expect(lib.sectionMobs("general", "general", "", "", "", noBoard(), catalog)).toEqual([]);
        expect(lib.sectionMobs("boss", "hyjal/anetheron", "Anetheron", "", "hyjal", noBoard(), null).map((m) => m.id)).toEqual(["b:hyjal/anetheron"]);
    });
    it("adds and removes mobs on the board, each once", () => {
        let b = lib.addMobs({ mobs: [] }, [{ id: "d:infernal", name: "Towering Infernal", icon: "" }]);
        b = lib.addMobs(b, [{ id: "d:infernal", name: "x", icon: "" }, { id: "d:gathios", name: "Gathios", icon: "" }]);
        expect(b.mobs.map((m) => m.id)).toEqual(["d:infernal", "d:gathios"]);
        expect(lib.removeMob(b, "d:infernal").mobs.map((m) => m.id)).toEqual(["d:gathios"]);
    });
    it("a mob target shows the live catalog entry, else the snapshot the plan kept", () => {
        const ctx = { slots: [], players: new Map(), catalog };
        const live = lib.resolveTarget(lib.mobTarget({ id: "d:zerevor", name: "old name", icon: "old" }), ctx);
        expect(live).toMatchObject({ kind: "mob", label: "High Nethermancer Zerevor", icon: "spell_fire_flamebolt" });
        const gone = lib.resolveTarget({ kind: "mob", ref: "c:deleted", name: "Wave 1", icon: "boss:601" }, ctx);
        expect(gone).toMatchObject({ label: "Wave 1", icon: "boss:601" });
        expect(lib.resolveTarget({ kind: "mob", ref: "c:x" }, { slots: [], players: new Map() }).label).toBe("?");
    });
    it("icon keys of a boss image and of a mob on the map", () => {
        expect(lib.bossIconOf("/bosses/608.jpg")).toBe("boss:608");
        expect(lib.bossIconOf("https://wow.zamimg.com/images/wow/icons/large/achievement_boss_illidan.jpg")).toBe("achievement_boss_illidan");
        expect(lib.bossIconOf("")).toBe("");
        expect(lib.mobIconKey("boss:608")).toBe("boss:608");
        expect(lib.mobIconKey("spell_fire_flamebolt")).toBe("wow:spell_fire_flamebolt");
        expect(lib.mobIconKey("")).toBe("enemy");
    });
    it("the spells of a type, the ones that fit the classes of the assignees first; a reference keeps a snapshot", () => {
        expect(lib.spellsFor("kick", catalog, ["Mage"]).map((s) => s.name)).toEqual(["Counterspell", "Kick"]);
        expect(lib.spellsFor("kick", catalog, []).map((s) => s.name)).toEqual(["Kick", "Counterspell"]);
        expect(lib.spellsFor("md", catalog, [])).toEqual([]);
        expect(lib.spellsFor("kick", null, [])).toEqual([]);
        expect(lib.spellRef(catalog.spells[0])).toEqual({ id: "d:curse-of-doom", name: "Curse of Doom", icon: "spell_shadow_auraofdarkness" });
    });
    it("the classes of a type come from the spells of the catalog, else from the built in list", () => {
        expect(lib.classesForType("kick", catalog)).toEqual(["Rogue", "Mage"]);
        expect(lib.classesForType("md", catalog)).toEqual(lib.ASSIGN_META.md.classes);
        expect(lib.fitsType("kick", { classId: "Rogue" }, catalog)).toBe(true);
        expect(lib.fitsType("kick", { classId: "Warrior" }, catalog)).toBe(false);
    });
    it("the icon and the text of a row come from its spell", () => {
        const row = { id: "a", type: "curse", title: "", spell: { id: "d:curse-of-doom", name: "Curse of Doom", icon: "spell_shadow_auraofdarkness" }, assignees: ["user:x"], targets: [], note: "", suggested: false };
        expect(lib.iconForTask(row)).toBe("spell_shadow_auraofdarkness");
    });
});

describe("the object a mob puts on the board", () => {
    const catalog = { mobs: [{ id: "d:treant", name: "Treant", kind: "add", instanceId: "forever-hyjal", bossKey: "x", icon: "ability_druid_forceofnature", note: "", source: "default", npc: 249823 }], spells: [] } as never;
    const ref = { id: "d:treant", name: "Treant", icon: "ability_druid_forceofnature" };
    it("names the mob by its NPC id whenever the catalog has one, model list loaded or not; without one it keeps its own icon", () => {
        expect(lib.mobObjectKey(ref, catalog)).toBe("mob:249823");
        expect(lib.mobObjectKey({ id: "d:hand", name: "Hand", icon: "" }, catalog)).toBe("enemy");
        expect(lib.mobObjectKey(ref, null)).toBe("wow:ability_druid_forceofnature");
        const noNpc = { mobs: [{ ...(catalog as { mobs: object[] }).mobs[0], npc: undefined }], spells: [] } as never;
        expect(lib.mobObjectKey(ref, noNpc)).toBe("wow:ability_druid_forceofnature");
    });
    it("inserts the same object as the crosshair: icon, name, mob id; the boss keeps its boss key", () => {
        expect(lib.mobInsertSpec(ref, catalog)).toEqual({ type: "icon", iconKey: "mob:249823", label: "Treant", mobId: "d:treant" });
        expect(lib.mobInsertSpec({ id: "b:hyjal/x", name: "X", icon: "boss:609" }, catalog).iconKey).toBe("boss:609");
    });
});
