const fs = require("fs");
const path = require("path");
const { toEnglish, RULES } = require("../../../src/utils/signup/botEnglish");

// German markers that must not survive a translation.
const GERMAN = /[äöüÄÖÜß]|\b(der|die|das|du|dich|deinem|nicht|nur|noch|bitte|kein|keine|ist|wurde|voll)\b/i;

/** The fixed (non-template) sentences a module hands to `fail(...)` / `error:` / `notice:`. */
function literalSentences(file, pattern) {
    const src = fs.readFileSync(path.join(__dirname, "../../../src/services/signups", file), "utf8");
    return [...src.matchAll(pattern)].map((m) => m[1]);
}

describe("utils/signup/botEnglish", () => {
    it("translates every fixed refusal of the signup service", () => {
        const sentences = literalSentences("signupService.js", /fail\("[a-z_]+", "([^"]+)"\)/g);
        expect(sentences.length).toBeGreaterThan(8);
        for (const s of sentences) {
            const en = toEnglish(s);
            expect({ s, en }).toEqual({ s, en: expect.not.stringMatching(GERMAN) });
        }
    });

    it("translates the service's templated refusals and notices", () => {
        expect(toEnglish("Unbekannter Anmeldestatus „foo“.")).toBe("Unknown signup status “foo”.");
        expect(toEnglish("Höchstens 3 Charaktere je Anmeldung.")).toBe("At most 3 characters per signup.");
        expect(toEnglish("Höchstens 5 Charaktere je Anmeldung in dieser Kategorie.")).toBe("At most 5 characters per signup in this category.");
        expect(toEnglish("mehr als 2 Charaktere je Anmeldung in dieser Kategorie")).toBe("more than 2 characters per signup in this category");
        expect(toEnglish("Zibbo steht nicht in deinem Profil.")).toBe("Zibbo is not in your profile.");
        expect(toEnglish("Diese Spezialisierung ist für Zibbo nicht im Profil hinterlegt.")).toBe("This spec is not in your profile for Zibbo.");
        expect(toEnglish("Der Raid ist voll (25/25) – es geht keine Anmeldung mehr. Frag die Raidleitung."))
            .toBe("The raid is full (25/25) – no more signups. Ask the raid lead.");
        expect(toEnglish("Der Raid ist voll (25/25) – du stehst auf der Warteliste (Ersatz). Ob jemand nachrückt, entscheidet die Raidleitung."))
            .toBe("The raid is full (25/25) – you are on the waiting list (reserve). The raid lead decides who moves up.");
        expect(toEnglish("Keiner der gewählten Charaktere passt")).toBe("None of the picked characters fits");
        expect(toEnglish("Klasse passt nicht zu diesem Raid")).toBe("class does not fit this raid");
    });

    it("translates the profile store's errors", () => {
        expect(toEnglish("Bitte einen Namen angeben.")).toBe("Please enter a name.");
        expect(toEnglish("Bitte eine Klasse angeben.")).toBe("Please pick a class.");
        expect(toEnglish("Höchstens 10 Charaktere.")).toBe("At most 10 characters.");
    });

    it("translates every refusal of the guild bank", () => {
        const store = fs.readFileSync(path.join(__dirname, "../../../src/stores/loot/guildBankStore.js"), "utf8");
        const service = fs.readFileSync(path.join(__dirname, "../../../src/services/signups/guildBank.js"), "utf8");
        const sentences = [...`${store}\n${service}`.matchAll(/(?:error: |NOT_SET_UP = )"([^"`$]+\.)"/g)].map((m) => m[1]);
        expect(sentences.length).toBeGreaterThan(5);
        for (const s of sentences) {
            const en = toEnglish(s);
            expect({ s, en }).toEqual({ s, en: expect.not.stringMatching(GERMAN) });
        }
        expect(toEnglish("Die Menge muss eine ganze Zahl von 1 bis 9999 sein.")).toBe("The amount must be a whole number from 1 to 9999.");
        expect(toEnglish("⚠️ Höchstens 5 offene Anfragen – warte, bis die Orga eine erledigt hat.")).toBe("⚠️ At most 5 open requests – wait until the orga has handled one.");
        // the request from the stock (#633): the item, maxPerRequest, what is left
        expect(toEnglish("Diesen Gegenstand gibt es gerade nicht in der Gildenbank.")).toBe("This item is not available in the guild bank right now.");
        expect(toEnglish("Höchstens 5 pro Anfrage.")).toBe("At most 5 per request.");
        // the waiting list (#775)
        expect(toEnglish("Höchstens 10 Einträge auf der Warteliste – warte, bis einer drankommt.")).toBe("At most 10 entries on the waiting list – wait until one is your turn.");
    });

    it("translates every fixed refusal of absences and attendances", () => {
        const store = fs.readFileSync(path.join(__dirname, "../../../src/stores/events/availabilityStore.js"), "utf8");
        const service = fs.readFileSync(path.join(__dirname, "../../../src/services/signups/availability.js"), "utf8");
        const sentences = [...`${store}\n${service}`.matchAll(/(?:error:|return) "([^"`$]+\.)"/g)].map((m) => m[1]);
        expect(sentences.length).toBeGreaterThan(6);
        for (const s of sentences) {
            const en = toEnglish(s);
            expect({ s, en }).toEqual({ s, en: expect.not.stringMatching(GERMAN) });
        }
        expect(toEnglish("Höchstens 20 Einträge – lösche zuerst einen alten.")).toBe("At most 20 entries – delete an old one first.");
        expect(toEnglish("Höchstens 180 Tage auf einmal.")).toBe("At most 180 days at once.");
    });

    it("translates every refusal of the character-name rule", () => {
        const { validateCharacterName } = require("../../../src/utils/signup/characterNames");
        const cases = [
            ["", {}], ["A B C", { lastName: true }], ["Aldric Sturmwind", { lastName: false }],
            ["Ab1", {}], ["Aldric St1", { lastName: true }], ["A1 Sturmwind", { lastName: true }],
            ["A", {}], ["A Sturmwind", { lastName: true }], ["Aldric S", { lastName: true }],
            ["Abcdefghijklm", {}], ["Abcdefghijklm Sturm", { lastName: true }], ["Aldric Abcdefghijklm", { lastName: true }],
            ["Fuckface", {}],
        ];
        for (const [name, opts] of cases) {
            const { error } = validateCharacterName(name, opts);
            expect(error).toBeTruthy();
            expect({ error, en: toEnglish(error) }).toEqual({ error, en: expect.not.stringMatching(GERMAN) });
        }
        expect(toEnglish("Der Vorname hat 13 Buchstaben – höchstens 12.")).toBe("The first name has 13 letters – at most 12.");
    });

    it("translates the setup's bench reasons", () => {
        expect(toEnglish("Raid voll (10/10)")).toBe("Raid full (10/10)");
        expect(toEnglish("Heiler voll (3/3)")).toBe("Healers full (3/3)");
        expect(toEnglish("Anwesenheit 42 %")).toBe("Attendance 42%");
        expect(toEnglish("War zuletzt dabei")).toBe("Was in the last raid");
        expect(toEnglish("Andere passten besser in die Aufstellung")).toBe("Others fitted the lineup better");
        expect(toEnglish("Hat die ID aus Karazhan")).toBe("Has the lockout from Karazhan");
        expect(toEnglish("Stand in Karazhan auf der Bank")).toBe("Was on the bench in Karazhan");
    });

    it("keeps a leading marker and works line by line", () => {
        expect(toEnglish("⚠️ Für diesen Raid brauchst du eine Raider-Rolle.")).toBe("⚠️ You need a raider role for this raid.");
        expect(toEnglish("✅ Saved\n⏳ Der Raid ist damit voll – die Anmeldung ist jetzt geschlossen."))
            .toBe("✅ Saved\n⏳ The raid is now full – signups are closed.");
    });

    it("passes unknown text, empty text and English through unchanged", () => {
        expect(toEnglish("Irgendwas Neues")).toBe("Irgendwas Neues");
        expect(toEnglish("")).toBe("");
        expect(toEnglish(null)).toBe("");
        expect(toEnglish("This event no longer exists.")).toBe("This event no longer exists.");
    });

    it("has no German left in any replacement", () => {
        for (const [, english] of RULES) expect(english).not.toMatch(GERMAN);
    });
});
