// Der Raider-Organizer (src/utils/signup/organizerPanel.js): das Panel einer Raid-Kategorie
// als Components-V2-Nachricht und die persönlichen Antworten "Mein Raid" und "Auswertung".
const { organizerPayload, myRaidPayload, myReportPayload, MAX_LINKS } = require("../../../src/utils/signup/organizerPanel");

const V2_FLAG = 32768;
const START = 1900000000;

const container = (payload) => payload.components[0];
// every component of the container, depth first
function walk(node, out = []) {
    out.push(node);
    for (const child of [...(node.components || []), ...(node.accessory ? [node.accessory] : [])]) walk(child, out);
    return out;
}
const all = (payload) => walk(container(payload));
const texts = (payload) => all(payload).filter((c) => c.type === 10).map((c) => c.content);
const buttons = (payload) => all(payload).filter((c) => c.type === 2);
const customIds = (payload) => buttons(payload).map((b) => b.custom_id).filter(Boolean);
const linkButtons = (payload) => buttons(payload).filter((b) => b.style === 5);
const embedOf = (payload) => payload.embeds[0].data || payload.embeds[0];
const rowButtons = (payload) => payload.components.flatMap((r) => r.toJSON().components);

describe("organizerPayload", () => {
    const base = { categoryId: "cat1", categoryName: "╭・ TBC Montag", nextRaid: { startTime: START, attending: 18 } };

    it("ist eine Components-V2-Nachricht mit einem blauen Container und ohne Embeds", () => {
        const payload = organizerPayload(base);
        expect(payload.flags).toBe(V2_FLAG);
        expect(payload.embeds).toEqual([]);
        expect(payload.components).toHaveLength(1);
        expect(container(payload)).toMatchObject({ type: 17, accent_color: 0x1ea1f1 });
    });

    it("nennt die Kategorie ohne Deko, auf Deutsch als Standard", () => {
        expect(texts(organizerPayload(base))[0]).toBe("## Raid-Zentrale · TBC Montag\n-# Alles für deine TBC Montag-Raids an einem Ort");
        expect(texts(organizerPayload({ categoryId: "cat1" }))[0]).toBe("## Raid-Zentrale\n-# Alles für deine Raids an einem Ort");
    });

    it("spricht Englisch mit lang en", () => {
        const payload = organizerPayload({ ...base, lang: "en" });
        expect(texts(payload)[0]).toBe("## Raid hub · TBC Montag\n-# Everything for your TBC Montag raids in one place");
        expect(texts(payload).join("\n")).toContain("**Next raid**");
        expect(texts(payload).join("\n")).toContain("Personal answers are only visible to you");
        expect(buttons(payload).map((b) => b.label)).toEqual(["My raid", "Mark absent", "Mark attending", "My entries", "Evaluation"]);
    });

    it("trägt die fünf Knöpfe in der Reihenfolge, in der sie im Panel stehen (r, a, p, l, o)", () => {
        const ids = customIds(organizerPayload(base));
        // the section's button comes first (the next raid sits above the absence row)
        expect(ids).toEqual(["availability:r:cat1", "availability:a:cat1", "availability:p:cat1", "availability:l:cat1", "availability:o:cat1"]);
        expect(buttons(organizerPayload(base)).map((b) => b.label)).toEqual(["Mein Raid", "Abwesend eintragen", "Dabei eintragen", "Meine Einträge", "Auswertung"]);
    });

    it("zeigt den nächsten Raid mit Discord-Zeitstempeln und der Zahl der Anmeldungen", () => {
        const payload = organizerPayload(base);
        const section = all(payload).find((c) => c.type === 9);
        expect(section.components[0].content).toBe(`📅 **Nächster Raid** · <t:${START}:d> <t:${START}:t>\n-# <t:${START}:R> · 18 angemeldet`);
        expect(section.accessory).toMatchObject({ type: 2, style: 1, custom_id: "availability:r:cat1", label: "Mein Raid" });
    });

    it("nimmt das Datums-Icon des Bots statt 📅, wenn es hochgeladen ist", () => {
        const payload = organizerPayload({ ...base, emojis: { eh_ui_date: { id: "3", name: "eh_ui_date" } } });
        const section = all(payload).find((c) => c.type === 9);
        expect(section.components[0].content).toMatch(/^<:eh_ui_date:3> \*\*Nächster Raid\*\*/);
    });

    it("ohne nächsten Raid fehlt der Mein-Raid-Knopf, der Text sagt es", () => {
        for (const nextRaid of [null, undefined, { startTime: 0, attending: 0 }]) {
            const payload = organizerPayload({ categoryId: "cat1", nextRaid });
            expect(customIds(payload)).toEqual(["availability:a:cat1", "availability:p:cat1", "availability:l:cat1", "availability:o:cat1"]);
            expect(texts(payload)).toContain("📅 **Nächster Raid**\n-# Noch kein Raid geplant.");
        }
        expect(texts(organizerPayload({ categoryId: "c", lang: "en" }))).toContain("📅 **Next raid**\n-# No raid planned yet.");
    });

    it("hat die Auswertung als Bereich mit Knopf und trennt die Bereiche mit Linien", () => {
        const payload = organizerPayload(base);
        const sections = all(payload).filter((c) => c.type === 9);
        expect(sections).toHaveLength(2);
        expect(sections[1].components[0].content).toContain("📊 **Deine Auswertung**");
        expect(sections[1].accessory).toMatchObject({ custom_id: "availability:o:cat1", label: "Auswertung" });
        const separators = all(payload).filter((c) => c.type === 14);
        expect(separators.filter((s) => s.divider === true && s.spacing === 2).length).toBeGreaterThanOrEqual(3);
        expect(separators.filter((s) => s.divider === false && s.spacing === 1).length).toBeGreaterThanOrEqual(1);
        expect(texts(payload).at(-1)).toBe("-# Persönliche Antworten siehst nur du");
    });

    it("zeigt Link-Knöpfe nur, wenn es Links gibt", () => {
        expect(linkButtons(organizerPayload(base))).toEqual([]);
        expect(texts(organizerPayload(base)).join("\n")).not.toContain("Links");
        const payload = organizerPayload({ ...base, links: [{ label: "WCL", url: "https://wcl.example/a" }, { label: "Sheet", url: "https://sheet.example" }] });
        expect(linkButtons(payload).map((b) => [b.label, b.url])).toEqual([["WCL", "https://wcl.example/a"], ["Sheet", "https://sheet.example"]]);
        expect(texts(payload)).toContain("🔗 **Links**");
        // link buttons carry no custom id
        expect(customIds(payload)).toHaveLength(5);
    });

    it("zeigt höchstens fünf Links und lässt unvollständige weg", () => {
        const links = Array.from({ length: 8 }, (_, i) => ({ label: `L${i}`, url: `https://x.example/${i}` }));
        expect(MAX_LINKS).toBe(5);
        expect(linkButtons(organizerPayload({ ...base, links }))).toHaveLength(5);
        const partial = organizerPayload({ ...base, links: [{ label: "", url: "https://x.example" }, { label: "Ohne", url: "" }, null] });
        expect(linkButtons(partial)).toEqual([]);
        expect(texts(partial).join("\n")).not.toContain("🔗");
    });

    it("kommt ohne Angaben aus", () => {
        const payload = organizerPayload();
        expect(payload.flags).toBe(V2_FLAG);
        expect(customIds(payload)).toEqual(["availability:a:", "availability:p:", "availability:l:", "availability:o:"]);
    });

    it("zeigt die Gildenbank nur mit gesetztem Kanal, zwischen Auswertung und Links", () => {
        const links = [{ label: "WCL", url: "https://www.warcraftlogs.com/guild/1" }];
        expect(customIds(organizerPayload({ ...base, links }))).not.toContain("availability:b:cat1");
        expect(texts(organizerPayload(base)).join("\n")).not.toContain("Gildenbank");

        const payload = organizerPayload({ ...base, links, guildBank: true });
        expect(customIds(payload)).toEqual(["availability:r:cat1", "availability:a:cat1", "availability:p:cat1", "availability:l:cat1", "availability:o:cat1", "availability:b:cat1"]);
        const nodes = all(payload);
        const bank = nodes.filter((c) => c.type === 9).pop();
        expect(bank.components[0].content).toBe("🏦 **Gildenbank**\n-# Mats, Tränke oder Verzauberungen anfragen – die Orga meldet sich per DM");
        expect(bank.accessory).toMatchObject({ type: 2, style: 2, custom_id: "availability:b:cat1", label: "Anfrage stellen" });
        const evaluation = nodes.findIndex((c) => c.type === 10 && c.content.includes("Deine Auswertung"));
        const linksHead = nodes.findIndex((c) => c.type === 10 && c.content.includes("**Links**"));
        expect(nodes.indexOf(bank)).toBeGreaterThan(evaluation);
        expect(nodes.indexOf(bank)).toBeLessThan(linksHead);

        const en = organizerPayload({ ...base, guildBank: true, lang: "en" });
        expect(buttons(en).map((b) => b.label).pop()).toBe("Make a request");
        expect(all(en).filter((c) => c.type === 9).pop().components[0].content).toContain("**Guild bank**");
    });

    describe("ausgeschaltete Bereiche (#969)", () => {
        const links = [{ label: "WCL", url: "https://www.warcraftlogs.com/guild/1" }];
        const full = { ...base, links, guildBank: true };
        const dividers = (payload) => all(payload).filter((c) => c.type === 14 && c.divider).length;

        it("zeigt mit fehlenden Schaltern alles wie bisher", () => {
            expect(JSON.stringify(organizerPayload({ ...full, features: {} }))).toBe(JSON.stringify(organizerPayload(full)));
            expect(dividers(organizerPayload(full))).toBe(5);
        });

        it("lässt einen ausgeschalteten Bereich samt Trenner weg", () => {
            const payload = organizerPayload({ ...full, features: { evaluation: false } });
            expect(customIds(payload)).not.toContain("availability:o:cat1");
            expect(texts(payload).join("\n")).not.toContain("Deine Auswertung");
            expect(dividers(payload)).toBe(4);
            expect(JSON.stringify(payload)).not.toBe(JSON.stringify(organizerPayload(full)));
        });

        it("nimmt jeden Bereich einzeln heraus", () => {
            expect(customIds(organizerPayload({ ...full, features: { nextRaid: false } }))[0]).toBe("availability:a:cat1");
            expect(customIds(organizerPayload({ ...full, features: { attendance: false } }))).toEqual(["availability:r:cat1", "availability:o:cat1", "availability:b:cat1"]);
            expect(customIds(organizerPayload({ ...full, features: { guildBank: false } }))).not.toContain("availability:b:cat1");
            const noLinks = organizerPayload({ ...full, features: { links: false } });
            expect(linkButtons(noLinks)).toEqual([]);
            expect(texts(noLinks).join("\n")).not.toContain("**Links**");
        });

        it("lässt die Gildenbank ohne Kanal weg, auch wenn ihr Schalter an ist", () => {
            expect(customIds(organizerPayload({ ...base, guildBank: false, features: { guildBank: true } }))).not.toContain("availability:b:cat1");
        });

        const HEAD = "## Raid-Zentrale · TBC Montag\n-# Alles für deine TBC Montag-Raids an einem Ort";
        const NOTHING = "-# In dieser Zentrale ist gerade nichts eingeschaltet.";
        const FOOTER = "-# Persönliche Antworten siehst nur du";

        it("sagt bei allem aus knapp, dass nichts eingeschaltet ist", () => {
            const off = { nextRaid: false, attendance: false, evaluation: false, guildBank: false, links: false };
            const payload = organizerPayload({ ...full, features: off });
            expect(texts(payload)).toEqual([HEAD, NOTHING]);
            expect(buttons(payload)).toEqual([]);
            expect(dividers(payload)).toBe(1);
        });

        it("sagt es auch, wenn nur die Gildenbank an ist, aber ihr Kanal fehlt", () => {
            const onlyBank = { nextRaid: false, attendance: false, evaluation: false, guildBank: true, links: false };
            const payload = organizerPayload({ ...full, guildBank: false, features: onlyBank });
            expect(texts(payload)).toEqual([HEAD, NOTHING]);
            expect(texts(organizerPayload({ ...full, features: onlyBank })).join("\n")).not.toContain(NOTHING);
        });

        it("zeigt die Fußzeile nur mit einem Bereich mit persönlicher Antwort", () => {
            expect(texts(organizerPayload(full))).toContain(FOOTER);
            const onlyLinks = { nextRaid: false, attendance: false, evaluation: false, guildBank: false };
            const links = texts(organizerPayload({ ...full, features: onlyLinks }));
            expect(links.join("\n")).toContain("**Links**");
            expect(links).not.toContain(FOOTER);
            expect(links).not.toContain(NOTHING);
            // the next raid without a raid has no "My raid" button, so nothing personal either
            const noRaid = texts(organizerPayload({ ...full, nextRaid: null, features: { ...onlyLinks, nextRaid: true, links: false } }));
            expect(noRaid).not.toContain(FOOTER);
            for (const key of ["attendance", "evaluation", "guildBank"]) {
                expect(texts(organizerPayload({ ...full, features: { ...onlyLinks, [key]: true } }))).toContain(FOOTER);
            }
            expect(texts(organizerPayload({ ...full, features: { ...onlyLinks, nextRaid: true } }))).toContain(FOOTER);
        });
    });
});

describe("organizerPayload einer gemeinsamen Raid-Zentrale", () => {
    const REF = "h0123456789ab";
    const hub = {
        ref: REF,
        hubName: "PuGs",
        nextRaids: [
            { categoryName: "╭・ Kara Mittwoch", startTime: START, attending: 9 },
            { categoryName: "Gruul Freitag", startTime: 0, attending: 0 },
        ],
        guildBank: true,
        links: [{ label: "WCL", url: "https://www.warcraftlogs.com" }],
    };

    it("nennt die Zentrale ohne den Satz je Kategorie", () => {
        expect(texts(organizerPayload(hub))[0]).toBe("## Raid-Zentrale · PuGs\n-# Alles für deine Raids an einem Ort");
        expect(texts(organizerPayload({ ...hub, hubName: "" }))[0]).toBe("## Raid-Zentrale\n-# Alles für deine Raids an einem Ort");
    });

    it("zeigt je Kategorie eine Zeile in einem Text, mit Mein-Raid-Knopf", () => {
        const payload = organizerPayload(hub);
        const block = texts(payload).find((t) => t.includes("Nächster Raid"));
        expect(block.split("\n")).toEqual([
            "📅 **Nächster Raid**",
            `**Kara Mittwoch** · <t:${START}:d> <t:${START}:t> · <t:${START}:R> · 9 angemeldet`,
            "**Gruul Freitag** · Noch kein Raid geplant.",
        ]);
        expect(customIds(payload)[0]).toBe(`availability:r:${REF}`);
    });

    it("trägt in allen Knöpfen die Zentralen-ID statt einer Kategorie", () => {
        const ids = customIds(organizerPayload(hub));
        expect(ids).toEqual(["r", "a", "p", "l", "o", "b"].map((a) => `availability:${a}:${REF}`));
    });

    it("ohne geplanten Raid fehlt Mein Raid", () => {
        const payload = organizerPayload({ ...hub, nextRaids: [{ categoryName: "Kara", startTime: 0 }] });
        expect(customIds(payload)).not.toContain(`availability:r:${REF}`);
        expect(texts(organizerPayload({ ...hub, nextRaids: [] }))).toContain("📅 **Nächster Raid**\n-# Noch kein Raid geplant.");
    });

    it("spricht Englisch", () => {
        const payload = organizerPayload({ ...hub, lang: "en" });
        expect(texts(payload)[0]).toBe("## Raid hub · PuGs\n-# Everything for your raids in one place");
        expect(texts(payload).join("\n")).toContain("· 9 signed up");
    });

    it("bleibt mit zehn Kategorien bei einem Text und weit unter 40 Komponenten", () => {
        const many = Array.from({ length: 10 }, (_, i) => ({ categoryName: `Kategorie ${i} ${"x".repeat(80)}`, startTime: START + i, attending: i }));
        const payload = organizerPayload({ ...hub, nextRaids: many, links: Array.from({ length: 5 }, (_, i) => ({ label: `L${i}`, url: `https://x.de/${i}` })) });
        const block = texts(payload).find((t) => t.includes("Nächster Raid"));
        expect(block.split("\n")).toHaveLength(11);
        expect(block.length).toBeLessThan(4000);
        expect(all(payload).length).toBeLessThanOrEqual(40);
    });

    it("schneidet überlange Zeilen vor Discords Textgrenze ab", () => {
        const huge = Array.from({ length: 60 }, (_, i) => ({ categoryName: "y".repeat(90), startTime: START + i, attending: 1 }));
        const block = texts(organizerPayload({ ...hub, nextRaids: huge })).find((t) => t.includes("Nächster Raid"));
        expect(block.length).toBeLessThanOrEqual(3900);
    });

    it("hält sich an die abgeschalteten Bereiche", () => {
        const payload = organizerPayload({ ...hub, features: { nextRaid: false, guildBank: false } });
        expect(customIds(payload)).toEqual(["a", "p", "l", "o"].map((a) => `availability:${a}:${REF}`));
    });
});

describe("myRaidPayload", () => {
    const event = { title: "Karazhan", startTime: START };
    const urls = { signupUrl: "https://discord.example/m", planUrl: "https://eh.example/p/abc" };
    const description = (payload) => embedOf(payload).description;

    it("nennt Titel mit Kategorie, Zeit und die Anmeldung", () => {
        const payload = myRaidPayload({ event, signup: { status: "signed", character: "Zibbo" }, specText: "Heilig", categoryName: "╭・ TBC Montag" });
        expect(embedOf(payload).title).toBe("Karazhan · TBC Montag");
        expect(description(payload)).toBe(`📅 <t:${START}:d> <t:${START}:t> · <t:${START}:R>\n\nDu bist als **Zibbo** · Heilig angemeldet.`);
        expect(payload.components).toEqual([]);
    });

    // Several raids in one answer (a shared hub): each button names its raid, cut to Discord's 80.
    it("nennt den Raid im Knopf, wenn ein tag gesetzt ist, höchstens 80 Zeichen", () => {
        const labelsOf = (payload) => payload.components[0].components.map((c) => c.data.label);
        expect(labelsOf(myRaidPayload({ event, ...urls, lang: "en" }))).toEqual(["Sign up", "Raid plan"]);
        expect(labelsOf(myRaidPayload({ event, ...urls, lang: "en", tag: "╭・ TBC Montag" }))).toEqual(["Sign up · TBC Montag", "Raid plan · TBC Montag"]);
        const long = labelsOf(myRaidPayload({ event, ...urls, lang: "en", tag: "x".repeat(120) }));
        expect(long.every((l) => l.length === 80)).toBe(true);
    });

    // The bot's own icons where it has them: spec icon before the name, status and date icons.
    it("zeigt Spec-, Status- und Datums-Icon des Bots, wenn es sie gibt", () => {
        const emojis = {
            eh_mage_arcane: { id: "1", name: "eh_mage_arcane" },
            eh_ui_signed: { id: "2", name: "eh_ui_signed" },
            eh_ui_date: { id: "3", name: "eh_ui_date" },
        };
        const payload = myRaidPayload({ event, signup: { status: "signed", character: "Devire" }, specText: "Arkan", specKey: "Mage-Arcane", emojis });
        expect(description(payload)).toBe(`<:eh_ui_date:3> <t:${START}:d> <t:${START}:t> · <t:${START}:R>\n\n<:eh_ui_signed:2> Du bist als **<:eh_mage_arcane:1> Devire** · Arkan angemeldet.`);
        // an unknown spec or a missing emoji: just the name, no gap
        const plain = myRaidPayload({ event, signup: { status: "signed", character: "Devire" }, specText: "Arkan", specKey: "Mage-Fire", emojis: {} });
        expect(description(plain)).toContain("Du bist als **Devire** · Arkan angemeldet.");
        // no signup: no status icon
        expect(description(myRaidPayload({ event, emojis })).split("\n\n")[1]).toBe("Du bist noch nicht angemeldet.");
    });

    it.each([
        ["signed", "Du bist als **Zibbo** · Heilig angemeldet."],
        ["late", "Du bist als **Zibbo** · Heilig angemeldet, kommst aber später."],
        ["tentative", "Du bist als **Zibbo** · Heilig vorläufig angemeldet."],
        ["bench", "Du stehst mit **Zibbo** · Heilig auf der Ersatzbank."],
    ])("sagt den Status %s", (status, line) => {
        const payload = myRaidPayload({ event, signup: { status, character: "Zibbo" }, specText: "Heilig" });
        expect(description(payload).split("\n\n")[1]).toBe(line);
    });

    it("sagt eine Abmeldung und eine fehlende Anmeldung", () => {
        expect(description(myRaidPayload({ event, signup: { status: "absence" } }))).toContain("Du hast dich für diesen Raid abgemeldet.");
        expect(description(myRaidPayload({ event, signup: null }))).toContain("Du bist noch nicht angemeldet.");
    });

    it("nimmt einen unbekannten Status wie Dabei und füllt fehlende Angaben mit ?", () => {
        expect(description(myRaidPayload({ event, signup: { status: "weird" } }))).toContain("**?** · ?");
    });

    it("spricht Englisch", () => {
        const payload = myRaidPayload({ event, signup: null, signupUrl: urls.signupUrl, lang: "en" });
        expect(description(payload)).toContain("You are not signed up yet.");
        expect(rowButtons(payload).map((b) => b.label)).toEqual(["Sign up"]);
    });

    it("hat Anmelden bzw. Zur Anmeldung und den Raidplan als Link-Knöpfe, je nach Adresse", () => {
        const none = rowButtons(myRaidPayload({ event, signup: null, ...urls }));
        expect(none.map((b) => [b.label, b.url, b.style])).toEqual([["Anmelden", urls.signupUrl, 5], ["Raidplan", urls.planUrl, 5]]);
        const signedUp = rowButtons(myRaidPayload({ event, signup: { status: "signed", character: "Z" }, ...urls }));
        expect(signedUp.map((b) => b.label)).toEqual(["Zur Anmeldung", "Raidplan"]);
        expect(rowButtons(myRaidPayload({ event, signup: null, signupUrl: urls.signupUrl })).map((b) => b.label)).toEqual(["Anmelden"]);
        expect(rowButtons(myRaidPayload({ event, signup: null, planUrl: urls.planUrl })).map((b) => b.label)).toEqual(["Raidplan"]);
        expect(myRaidPayload({ event, signup: null }).components).toEqual([]);
    });

    it("ohne Raid: ein Satz und keine Knöpfe", () => {
        const payload = myRaidPayload({ event: null, ...urls });
        expect(embedOf(payload)).toMatchObject({ title: "Nächster Raid", description: "Noch kein Raid geplant." });
        expect(payload.components).toEqual([]);
        expect(embedOf(myRaidPayload({ lang: "en" }))).toMatchObject({ title: "Next raid", description: "No raid planned yet." });
    });

    it("nimmt ohne Titel nur die Kategorie, ohne beides den Standardtitel", () => {
        expect(embedOf(myRaidPayload({ event: { startTime: START }, categoryName: "Raids" })).title).toBe("Raids");
        expect(embedOf(myRaidPayload({ event: { startTime: START } })).title).toBe("Nächster Raid");
    });
});

describe("myReportPayload", () => {
    const report = { title: "Karazhan Clear", generatedAt: START * 1000, character: "Zibbo" };

    it("nennt Auswertung, Datum und Charakter, mit Knöpfen zur Auswertung und zum Profil", () => {
        const payload = myReportPayload({ report, reportUrl: "https://eh.example/r/abc/p/2", profileUrl: "https://eh.example/profile" });
        expect(embedOf(payload).title).toBe("Deine Auswertung");
        expect(embedOf(payload).description).toBe(`**Karazhan Clear** · <t:${START}:D>\nDein Charakter: **Zibbo**`);
        expect(rowButtons(payload).map((b) => [b.label, b.url, b.style])).toEqual([
            ["Auswertung öffnen", "https://eh.example/r/abc/p/2", 5],
            ["Mein Profil", "https://eh.example/profile", 5],
        ]);
    });

    it("ohne Auswertung steht der Hinweis da und nur das Profil ist verlinkt", () => {
        const payload = myReportPayload({ report: null, reportUrl: "https://eh.example/r/abc", profileUrl: "https://eh.example/profile" });
        expect(embedOf(payload).description).toContain("Noch keine Auswertung mit einem deiner Charaktere.");
        expect(rowButtons(payload).map((b) => b.label)).toEqual(["Mein Profil"]);
    });

    it("lässt Knöpfe ohne Adresse weg", () => {
        expect(myReportPayload({ report, profileUrl: "https://eh.example/profile" }).components).toHaveLength(1);
        expect(rowButtons(myReportPayload({ report, profileUrl: "https://eh.example/profile" })).map((b) => b.label)).toEqual(["Mein Profil"]);
        expect(myReportPayload({ report }).components).toEqual([]);
        expect(myReportPayload().components).toEqual([]);
    });

    it("spricht Englisch und kommt ohne Datum und Titel aus", () => {
        const payload = myReportPayload({ report: { character: "Zibbo", generatedAt: 0 }, reportUrl: "https://x.example", lang: "en" });
        expect(embedOf(payload).title).toBe("Your evaluation");
        expect(embedOf(payload).description).toBe("**Raid** · \nYour character: **Zibbo**");
        expect(rowButtons(payload).map((b) => b.label)).toEqual(["Open evaluation"]);
        expect(embedOf(myReportPayload({ lang: "en" })).description).toContain("No evaluation with one of your characters yet.");
    });
});

describe("Emoji der Link-Knöpfe", () => {
    it("setzt das Emoji vor den Namen, nur wo eines gesetzt ist", () => {
        const payload = organizerPayload({ categoryId: "cat1", links: [{ label: "WCL", url: "https://wcl.example/a", emoji: "📊" }, { label: "Sheet", url: "https://sheet.example" }] });
        expect(linkButtons(payload).map((b) => b.emoji)).toEqual([{ name: "📊", animated: false }, undefined]);
    });
});
