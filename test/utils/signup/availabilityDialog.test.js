// Die Discord-Bausteine der Ab-/Anwesenheiten (src/utils/signup/availabilityDialog.js):
// customIds, Panel, Modal, Auswahl, Liste, Sitzungen.
const profiles = require("../../../src/stores/roster/raiderProfileStore");
const sessionStore = require("../../../src/stores/events/availabilitySessionStore");
const dialog = require("../../../src/utils/signup/availabilityDialog");
const { tempStoreFile } = require("../../helpers/tempStore");

const ANNA = "200000000000000001";
const SESSIONS_FILE = tempStoreFile("eh-availability-dialog-sessions.json");
const { asEmbed, cardButtons, isCardPayload } = require("../../helpers/card");

const embedOf = asEmbed;
const controls = (payload) => cardButtons(payload);
const ids = (payload) => controls(payload).map((c) => c.custom_id);
const control = (payload, id) => controls(payload).find((c) => c.custom_id === id);
const boxOf = (payload) => (typeof payload.components[0].toJSON === "function" ? payload.components[0].toJSON() : payload.components[0]);
const rowCount = (payload) => boxOf(payload).components.map((c) => (typeof c.toJSON === "function" ? c.toJSON() : c)).filter((c) => c.type === 1).length;

beforeAll(() => {
    profiles.useFile(tempStoreFile("eh-availability-dialog.json"));
    sessionStore.useFile(SESSIONS_FILE);
});
afterAll(() => {
    profiles.reset();
    profiles.useFile(null);
    sessionStore.useFile(null);
});
beforeEach(() => profiles.reset());

describe("customIds", () => {
    it("trennt Panel-Knöpfe und Auswahl-Schritte", () => {
        expect(dialog.parseId("availability:a:cat1")).toEqual({ token: "", action: "a", categoryId: "cat1" });
        expect(dialog.parseId("availability:l:")).toEqual({ token: "", action: "l", categoryId: "" });
        expect(dialog.parseId("availability:0a1b2c3d:save")).toEqual({ token: "0a1b2c3d", action: "save", categoryId: "" });
    });

    it("hält Sitzungen nur für den Raider, der sie begonnen hat, und nur zwei Stunden", () => {
        const token = dialog.createSession(ANNA, { kind: "absence" }, 1000);
        expect(dialog.getSession(token, "someone", 1000)).toBeNull();
        expect(dialog.getSession(token, ANNA, 2000)).toMatchObject({ kind: "absence", selected: null });
        expect(dialog.getSession(token, ANNA, 2000 + 90 * 60 * 1000)).toMatchObject({ kind: "absence" });
        expect(dialog.getSession(token, ANNA, 2000 + 90 * 60 * 1000 + dialog.SESSION_TTL + 1)).toBeNull();
        dialog.endSession(token);
        expect(dialog.getSession(token, ANNA, 2000)).toBeNull();
    });

    it("übersteht einen Neustart des Bots: die Auswahl liegt auf der Platte, eine Änderung bleibt mit saveSession", () => {
        const token = dialog.createSession(ANNA, { kind: "absence", from: "2026-10-24" });
        const session = dialog.getSession(token, ANNA);
        session.selected = ["eh-1"];
        dialog.saveSession(token, session);
        // a fresh copy of the module (the bot after a deploy) finds it again
        jest.isolateModules(() => {
            require("../../../src/stores/events/availabilitySessionStore").useFile(SESSIONS_FILE);
            const fresh = require("../../../src/utils/signup/availabilityDialog");
            expect(fresh.getSession(token, ANNA)).toMatchObject({ kind: "absence", from: "2026-10-24", selected: ["eh-1"] });
        });
        dialog.endSession(token);
    });
});

describe("Knöpfe und Modal", () => {
    it("die drei Knöpfe tragen die customIds der Kategorie", () => {
        const row = dialog.panelButtons("cat1", "en").toJSON();
        expect(row.components.map((b) => b.custom_id)).toEqual(["availability:a:cat1", "availability:p:cat1", "availability:l:cat1"]);
        expect(dialog.panelButtons().toJSON().components.map((b) => b.custom_id)).toEqual(["availability:a:", "availability:p:", "availability:l:"]);
    });

    it("die Knöpfe sind kürzer als die Fenster, die sie öffnen", () => {
        const labels = (lang) => dialog.panelButtons("cat1", lang).toJSON().components.map((b) => b.label);
        expect(labels("de")).toEqual(["Abwesend eintragen", "Dabei eintragen", "Meine Einträge"]);
        expect(labels("en")).toEqual(["Mark absent", "Mark attending", "My entries"]);
        expect(dialog.periodModal("absence", "cat1", "de").toJSON().title).toBe("Abwesenheit eintragen");
    });

    it("lässt die Deko vor dem Kategorienamen weg, behält aber einen Namen, der nur aus Deko besteht", () => {
        expect(dialog.plainCategoryName("╭・ TBC Montag")).toBe("TBC Montag");
        expect(dialog.plainCategoryName("🔥・Raids")).toBe("Raids");
        expect(dialog.plainCategoryName("  20er Raids ")).toBe("20er Raids");
        expect(dialog.plainCategoryName("★★")).toBe("★★");
        expect(dialog.plainCategoryName("")).toBe("");
    });

    it("das Modal fragt den Zeitraum, bei der Abwesenheit auch den Grund", () => {
        const absence = dialog.periodModal("absence", "cat1").toJSON();
        expect(absence.custom_id).toBe("availability:ma:cat1");
        expect(absence.components.map((r) => r.components[0].custom_id)).toEqual(["from", "to", "reason"]);
        const presence = dialog.periodModal("presence").toJSON();
        expect(presence.custom_id).toBe("availability:mp:");
        expect(presence.components.map((r) => r.components[0].custom_id)).toEqual(["from", "to"]);
    });
});

describe("Charaktere", () => {
    beforeEach(() => {
        profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }, { key: "Priest-Shadow", gear: "none" }] });
        profiles.addCharacter(ANNA, { name: "Devi Res", className: "Mage", versionId: "forever", specs: [{ key: "Mage-Arcane", gear: "usable" }] });
    });

    it("bietet jede Spec mit brauchbarem Gear an, auf Versionen beschränkbar", () => {
        const profile = profiles.getProfile(ANNA);
        expect(dialog.characterOptions(profile, null, "en").map((o) => o.label)).toEqual(["Zibbo · Holy", "Devi Res · Arcane"]);
        expect(dialog.characterOptions(profile).map((o) => o.label)).toEqual(["Zibbo · Heilig", "Devi Res · Arkan"]);
        expect(dialog.characterOptions(profile, ["forever"]).map((o) => o.key)).toEqual(["forever~devi res"]);
    });

    it("schlägt den ersten Charakter der Version vor", () => {
        const profile = profiles.getProfile(ANNA);
        expect(dialog.defaultCharacter(profile, "forever").character).toBe("Devi Res");
        expect(dialog.defaultCharacter(profile, "tbc", ["tbc"]).character).toBe("Zibbo");
        expect(dialog.defaultCharacter(profiles.getProfile("nobody"), "tbc")).toBeNull();
    });
});

describe("Auswahl, Liste, Ergebnis", () => {
    const raids = [{ id: "eh-a", title: "Kara", startTime: 1900000000 }, { id: "eh-b", title: "Gruul", startTime: 1900086400 }];

    it("Abwesenheit: alle Raids gewählt, Grund und Hinweis auf spätere Raids", () => {
        const session = { kind: "absence", from: "2030-03-17", to: "2030-03-20", comment: "Urlaub", selected: null };
        const payload = dialog.pickerPayload("0a1b2c3d", session, raids, { lang: "en" });
        expect(embedOf(payload).description).toContain("Reason: Urlaub");
        expect(embedOf(payload).description).toContain("(2 of 2)");
        expect(embedOf(payload).description).toContain("Raids created later in this period sign you off automatically.");
        const select = control(payload, "availability:0a1b2c3d:r");
        expect(select.max_values).toBe(2);
        expect(select.min_values).toBe(0);
        expect(select.options.every((o) => o.default)).toBe(true);
        expect(ids(payload)).toEqual(["availability:0a1b2c3d:r", "availability:0a1b2c3d:save", "availability:0a1b2c3d:x"]);
    });

    it("ohne Raid im Zeitraum nur Speichern, mit Fehlerhinweis auf Englisch", () => {
        const payload = dialog.pickerPayload("0a1b2c3d", { kind: "absence", from: "2030-03-17", to: "2030-03-17" }, [], { notice: "⚠️ Höchstens 180 Tage auf einmal.", lang: "en" });
        expect(embedOf(payload).description).toContain("No raid in this period yet.");
        expect(embedOf(payload).description).toContain("⚠️ At most 180 days at once.");
        expect(ids(payload)).toEqual(["availability:0a1b2c3d:save", "availability:0a1b2c3d:x"]);
    });

    describe("Filter", () => {
        const filters = {
            useful: true,
            leaders: [{ id: "l1", name: "Devihra" }, { id: "l2", name: "" }],
            series: [{ id: "cat1", name: "Kara", weekdays: [4, 6], time: "19:30" }, { id: "cat2", name: "", weekdays: [], time: "" }],
        };
        const session = { kind: "absence", from: "2030-03-17", to: "2030-03-20", selected: null };
        const pick = (payload, action) => control(payload, `availability:0a1b2c3d:${action}`);

        it("zeigt beide Auswahlfelder vor den Raids, nichts gewählt = alle", () => {
            const payload = dialog.pickerPayload("0a1b2c3d", session, raids, { lang: "de", filters });
            expect(ids(payload)).toEqual(["d", "w", "r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
            const days = pick(payload, "d");
            expect(days).toMatchObject({ placeholder: "Raidtage: alle", min_values: 0, max_values: 7 });
            expect(days.options.map((o) => [o.value, o.label]).slice(3, 5)).toEqual([["4", "Donnerstag"], ["5", "Freitag"]]);
            expect(pick(payload, "w")).toMatchObject({
                placeholder: "Raidleiter oder Serie: alle", min_values: 0, max_values: 4,
                options: [
                    { value: "s:cat1", label: "Serie Kara", description: "Do, Sa 19:30", default: false },
                    { value: "s:cat2", label: "Serie", description: "Serie", default: false },
                    { value: "l:l1", label: "Devihra", description: "Raidleiter", default: false },
                    { value: "l:l2", label: "l2", default: false },
                ],
            });
        });

        it("zeigt die Auswahl und den Filter im Text, auch ohne passenden Raid", () => {
            const filter = { weekdays: [4], leaderIds: ["l1"], seriesIds: ["cat1"] };
            const payload = dialog.pickerPayload("0a1b2c3d", { ...session, filter }, [], { lang: "de", filters, filterLabel: "Do · Devihra" });
            expect(pick(payload, "d").options.filter((o) => o.default).map((o) => o.value)).toEqual(["4"]);
            expect(pick(payload, "w").options.filter((o) => o.default).map((o) => o.value)).toEqual(["s:cat1", "l:l1"]);
            expect(embedOf(payload).description).toContain("**Do · Devihra**");
            const up = dialog.pickerPayload("0a1b2c3d", { ...session, kind: "presence", filter }, [], { lang: "en", filters, filterLabel: "Thu" });
            expect(embedOf(up).description).toContain("Raids created later sign you up automatically when they fit: **Thu**.");
        });

        it("zeigt Tage und Leiter/Serien immer, ohne Leiter und Serien nur die Tage", () => {
            expect(ids(dialog.pickerPayload("0a1b2c3d", session, raids, { filters: { ...filters, useful: false } }))).toEqual(["d", "w", "r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
            expect(ids(dialog.pickerPayload("0a1b2c3d", session, raids, {}))).toEqual(["r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
            expect(ids(dialog.pickerPayload("0a1b2c3d", session, raids, { filters: { useful: true, leaders: [], series: [] } }))).toEqual(["d", "r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
        });

        it("behält das Gewählte unter den 25 Optionen und bleibt bei sechs Zeilen", () => {
            profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }] });
            const leaders = Array.from({ length: 30 }, (_, i) => ({ id: `l${i}`, name: `Leiter ${i}` }));
            const categories = [{ id: "c1", name: "TBC" }, { id: "c2", name: "Forever" }];
            const payload = dialog.pickerPayload("0a1b2c3d", { ...session, kind: "presence", filter: { leaderIds: ["l29"] } }, raids, { profile: profiles.getProfile(ANNA), filters: { ...filters, leaders }, categories });
            const who = pick(payload, "w");
            expect(who.options).toHaveLength(25);
            expect(who.options[0]).toMatchObject({ value: "l:l29", default: true });
            expect(ids(payload)).toEqual(["c", "k", "d", "w", "r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
            expect(rowCount(payload)).toBe(6);
        });

        it("liest die Werte der Auswahl", () => {
            expect(dialog.readWhoValues(["l:1", "s:cat1", "x", "l:", "l:2"])).toEqual({ leaderIds: ["1", "2"], seriesIds: ["cat1"] });
            expect(dialog.readWhoValues()).toEqual({ leaderIds: [], seriesIds: [] });
        });
    });

    describe("Kategorien", () => {
        const categories = [{ id: "c1", name: "╭・ TBC Montag" }, { id: "c2", name: "Forever" }, { id: "c3", name: "" }];
        const base = { kind: "absence", from: "2030-03-17", to: "2030-03-20", selected: null };

        it("bietet die Raid-Kategorien des Servers an, nichts gewählt = alle", () => {
            const payload = dialog.pickerPayload("0a1b2c3d", { ...base, scope: [{ guildId: "g1", categoryIds: [] }] }, raids, { lang: "de", categories });
            const k = control(payload, "availability:0a1b2c3d:k");
            expect(k).toMatchObject({ placeholder: "Kategorien: alle", min_values: 0, max_values: 3 });
            expect(k.options.map((o) => [o.value, o.label, o.default])).toEqual([["c1", "TBC Montag", false], ["c2", "Forever", false], ["c3", "c3", false]]);
            expect(control(dialog.pickerPayload("0a1b2c3d", base, raids, { lang: "en", categories }), "availability:0a1b2c3d:k").placeholder).toBe("Categories: all");
        });

        it("hakt die Kategorien des Eintrags vor", () => {
            const payload = dialog.pickerPayload("0a1b2c3d", { ...base, scope: [{ guildId: "g1", categoryIds: ["c2", "c3"] }] }, raids, { categories });
            expect(control(payload, "availability:0a1b2c3d:k").options.filter((o) => o.default).map((o) => o.value)).toEqual(["c2", "c3"]);
        });

        it("lässt die Auswahl weg, wenn der Server höchstens eine Raid-Kategorie hat", () => {
            expect(ids(dialog.pickerPayload("0a1b2c3d", base, raids, { categories: [categories[0]] }))).not.toContain("availability:0a1b2c3d:k");
            expect(ids(dialog.pickerPayload("0a1b2c3d", base, raids, {}))).not.toContain("availability:0a1b2c3d:k");
        });

        it("ohne Kategorienliste keine Auswahl, auch ganz ohne Optionen", () => {
            expect(ids(dialog.pickerPayload("0a1b2c3d", base, raids, { categories: null }))).not.toContain("availability:0a1b2c3d:k");
            expect(ids(dialog.pickerPayload("0a1b2c3d", base, raids))).toEqual(["r", "save", "x"].map((a) => `availability:0a1b2c3d:${a}`));
        });

        it("ein Bereich ohne categoryIds hakt nichts vor", () => {
            const payload = dialog.pickerPayload("0a1b2c3d", { ...base, scope: [{ guildId: "g1" }] }, raids, { categories });
            expect(control(payload, "availability:0a1b2c3d:k").options.some((o) => o.default)).toBe(false);
        });

        it("bei mehr als 25 Kategorien kommen die vorgehakten zuerst, damit sie im Bereich bleiben", () => {
            const many = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, name: `Kategorie ${i}` }));
            const payload = dialog.pickerPayload("0a1b2c3d", { ...base, scope: [{ guildId: "g1", categoryIds: ["c27", "c29"] }] }, raids, { categories: many });
            const k = control(payload, "availability:0a1b2c3d:k");
            expect(k.options).toHaveLength(25);
            expect(k.max_values).toBe(25);
            expect(k.options.slice(0, 3).map((o) => [o.value, o.default])).toEqual([["c27", true], ["c29", true], ["c0", false]]);
        });

        it("Raidleiter ohne Namen zeigen die ID, Filter ohne Serien nur die Raidleiter", () => {
            const payload = dialog.pickerPayload("0a1b2c3d", base, raids, { filters: { useful: false, leaders: [{ id: "l7" }] } });
            expect(control(payload, "availability:0a1b2c3d:w").options).toEqual([expect.objectContaining({ value: "l:l7", label: "l7" })]);
            const onlySeries = dialog.pickerPayload("0a1b2c3d", base, raids, { filters: { useful: false, series: [{ id: "s1", name: "Kara", weekdays: [], time: "" }] } });
            expect(control(onlySeries, "availability:0a1b2c3d:w").options.map((o) => o.value)).toEqual(["s:s1"]);
        });

        it("der Picker ist eine Karte: rot bei Abwesenheit, grün bei Anwesenheit", () => {
            const away = dialog.pickerPayload("0a1b2c3d", base, raids, {});
            const there = dialog.pickerPayload("0a1b2c3d", { ...base, kind: "presence" }, raids, {});
            expect(isCardPayload(away)).toBe(true);
            expect(away.embeds).toEqual([]);
            expect(embedOf(away).title).toBe("Abwesenheit eintragen");
            expect(embedOf(away).color).not.toBe(embedOf(there).color);
        });
    });

    it("Anwesenheit: Charakter-Auswahl mit dem gewählten als Vorgabe", () => {
        profiles.addCharacter(ANNA, { name: "Zibbo", className: "Priest", specs: [{ key: "Priest-Holy", gear: "ready" }] });
        const session = { kind: "presence", from: "2030-03-17", to: "2030-03-20", character: "Zibbo", characterKey: "zibbo", spec: "Priest-Holy", versionId: "tbc", selected: ["eh-b"] };
        const payload = dialog.pickerPayload("0a1b2c3d", session, raids, { profile: profiles.getProfile(ANNA), lang: "en" });
        expect(embedOf(payload).description).toContain("Character: **Zibbo** · Holy (TBC Anniversary)");
        const chars = control(payload, "availability:0a1b2c3d:c");
        expect(chars.options).toEqual([expect.objectContaining({ value: "zibbo|Priest-Holy", default: true })]);
        const raidSelect = control(payload, "availability:0a1b2c3d:r");
        expect(raidSelect.options.map((o) => o.default)).toEqual([false, true]);
    });

    it("die Liste zeigt Einträge, Löschen-Auswahl und die Knöpfe", () => {
        const entries = [
            { id: "e1", kind: "absence", from: "2030-03-17", to: "2030-03-20", comment: "Urlaub" },
            { id: "e2", kind: "presence", from: "2030-04-01", to: "2030-04-01", character: "Zibbo", spec: "Priest-Holy" },
        ];
        const payload = dialog.listPayload(entries, { categoryId: "cat1", lang: "en" });
        expect(embedOf(payload).description).toContain("🏖️ **Away** · Sun 17 Mar 2030 – Wed 20 Mar 2030 · Urlaub");
        expect(embedOf(payload).description).toContain("✅ **There** · Mon 1 Apr 2030 · Zibbo · Holy");
        expect(ids(payload)).toEqual(["availability:del:cat1", "availability:a:cat1", "availability:p:cat1", "availability:l:cat1"]);
        expect(embedOf(dialog.listPayload([], { lang: "en" })).description).toBe("No absence or attendance entered.");
        expect(embedOf(dialog.listPayload([])).description).toBe("Keine Ab- oder Anwesenheit eingetragen.");
    });

    it("die Liste nennt den Ort und mehrere Charaktere (neues Format)", () => {
        const entry = {
            id: "e3", kind: "presence", from: "2030-04-01", to: "2030-04-01", scope: [{ guildId: "g1", categoryIds: [] }],
            characters: [{ character: "Zibbo", spec: "Priest-Holy", versionId: "tbc" }, { character: "Zibbowar", spec: "Warrior-Protection", versionId: "tbc" }],
        };
        const payload = dialog.listPayload([entry], { lang: "en", placeOf: (e) => (e.id === "e3" ? "Pulse" : "") });
        expect(embedOf(payload).description).toContain("✅ **There** · Mon 1 Apr 2030 · Pulse · Zibbo · Holy, Zibbowar · Protection");
        const del = control(payload, "availability:del:");
        expect(del.options[0].description).toContain("Zibbowar · Protection");
    });

    it("das Ergebnis sagt, wenn die DM nicht ankam", () => {
        const summary = { title: "Absence saved", description: "x" };
        expect(embedOf(dialog.savedPayload(summary, { kind: "absence", dm: true, lang: "en" })).description).toBe("x");
        expect(embedOf(dialog.savedPayload(summary, { kind: "absence", dm: false, lang: "en" })).description).toContain("could not send you a DM");
        const away = dialog.savedPayload(summary, { kind: "absence", dm: true, lang: "en" });
        const there = dialog.savedPayload(summary, { kind: "presence", dm: true, lang: "en" });
        expect(isCardPayload(away)).toBe(true);
        expect(embedOf(away).title).toBe("Absence saved");
        expect(embedOf(away).color).not.toBe(embedOf(there).color);
    });
});
