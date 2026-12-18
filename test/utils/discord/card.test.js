const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags, StringSelectMenuBuilder } = require("discord.js");
const { card, cardFromEmbed, cardStack, countComponents, factsLine, KIND_COLORS, CARD_TEXT_LIMIT, MAX_COMPONENTS } = require("../../../src/utils/discord/card");

const container = (payload) => payload.components[0];
const texts = (payload) => container(payload).components
    .flatMap((c) => (c.type === ComponentType.TextDisplay ? [c.content] : c.type === ComponentType.Section ? c.components.map((t) => t.content) : []));
const btn = (label) => new ButtonBuilder().setCustomId(`x:${label}`).setLabel(label).setStyle(ButtonStyle.Secondary);

describe("card", () => {
    it("is one Components V2 container that sends and edits alike (empty content and embeds, nothing pings)", () => {
        const p = card({ title: "Zugesagt" });
        expect(p.flags & MessageFlags.IsComponentsV2).toBe(MessageFlags.IsComponentsV2);
        expect(p.flags & MessageFlags.Ephemeral).toBe(0);
        expect(p).toMatchObject({ content: "", embeds: [], allowedMentions: { parse: [] } });
        expect(p.components).toHaveLength(1);
        expect(container(p).type).toBe(ComponentType.Container);
    });

    it("colours its bar by kind; a colour of its own wins (the event's)", () => {
        expect(container(card({ kind: "ok", title: "a" })).accent_color).toBe(KIND_COLORS.ok);
        expect(container(card({ kind: "error", title: "a" })).accent_color).toBe(0xe5534b);
        expect(container(card({ kind: "warn", title: "a" })).accent_color).toBe(0xe0a33a);
        expect(container(card({ kind: "raid", color: 0x2bb39b, title: "a" })).accent_color).toBe(0x2bb39b);
        expect(container(card({ kind: "nope", title: "a" })).accent_color).toBe(KIND_COLORS.info);
    });

    it("lays out kicker, heading and text in one block, then the facts, the buttons after a line and the note", () => {
        const p = card({ kicker: "BT · Hyjal", title: "Gruppe 3 als Heiler", text: "Mit dir: Zibbip", facts: [["Gruppe", "3"], { name: "Rolle", value: "Heiler" }], buttons: [btn("Zum Kanal")], note: "Nur du siehst das", ephemeral: true });
        expect(texts(p)).toEqual(["-# BT · Hyjal\n## Gruppe 3 als Heiler\nMit dir: Zibbip", "**Gruppe** 3 · **Rolle** Heiler", "-# Nur du siehst das"]);
        const kinds = container(p).components.map((c) => c.type);
        expect(kinds).toEqual([ComponentType.TextDisplay, ComponentType.TextDisplay, ComponentType.Separator, ComponentType.ActionRow, ComponentType.TextDisplay]);
        expect(p.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
    });

    it("puts mentions in the first line and lets them ping", () => {
        const p = card({ kind: "warn", mentions: "<@1> <@2>", title: "Anmeldung fehlt" });
        expect(texts(p)[0]).toBe("<@1> <@2>");
        expect(p.allowedMentions).toEqual({ parse: ["users", "roles"] });
        expect(card({ mentions: "<@1>", allowedMentions: { users: ["1"] } }).allowedMentions).toEqual({ users: ["1"] });
    });

    it("shows a picture beside the heading as a section", () => {
        const sec = container(card({ title: "Raid", thumbnail: "https://x/y.png" })).components[0];
        expect(sec.type).toBe(ComponentType.Section);
        expect(sec.accessory).toMatchObject({ type: ComponentType.Thumbnail, media: { url: "https://x/y.png" } });
    });

    it("shows a big picture as a media gallery above the buttons, https only", () => {
        const comps = container(card({ title: "Rolle", text: "x", image: "https://x/big.png", buttons: [btn("a")] })).components;
        const gallery = comps.findIndex((c) => c.type === ComponentType.MediaGallery);
        expect(comps[gallery].items).toEqual([expect.objectContaining({ media: { url: "https://x/big.png" } })]);
        expect(gallery).toBeLessThan(comps.findIndex((c) => c.type === ComponentType.ActionRow));
        expect(container(card({ title: "a", image: "http://x/big.png" })).components.some((c) => c.type === ComponentType.MediaGallery)).toBe(false);
    });

    it("puts buttons five to a row and keeps ready rows (a select menu too)", () => {
        const select = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("s").addOptions({ label: "a", value: "a" }));
        const rows = container(card({ title: "a", buttons: [1, 2, 3, 4, 5, 6].map((n) => btn(`b${n}`)).concat([select]) })).components.filter((c) => c.type === ComponentType.ActionRow);
        expect(rows.map((r) => r.components.length)).toEqual([5, 1, 1]);
        expect(rows[2].components[0].type).toBe(ComponentType.StringSelect);
    });

    it("never sends more than Discord's 4000 characters of text", () => {
        const p = card({ title: "a", text: "x".repeat(5000), note: "n" });
        const total = texts(p).join("").length;
        expect(total).toBeLessThanOrEqual(CARD_TEXT_LIMIT);
        expect(texts(p)[0].endsWith("…")).toBe(true);
    });

    it("leaves out what is empty", () => {
        const p = card({ title: "Nur ein Titel", facts: [["Leer", ""]], fields: [] });
        expect(container(p).components).toHaveLength(1);
        expect(factsLine([[" ", " "], ["A", "1"], ["", "nur Wert"]])).toBe("**A** 1 · nur Wert");
    });
});

describe("cardFromEmbed", () => {
    it("turns an embed spec into a card: author over the heading, inline fields as facts, the others as blocks, footer as note", () => {
        const p = cardFromEmbed({ author: "Setup", title: "Gespeichert", description: "Alles da.", fields: [{ name: "Gruppe", value: "3", inline: true }, { name: "Notiz", value: "lang\nmehrzeilig" }], footer: { text: "EventHelper" }, color: 0x123456 }, { ephemeral: true });
        expect(texts(p)).toEqual(["-# Setup\n## Gespeichert\nAlles da.", "**Gruppe** 3", "**Notiz**\nlang\nmehrzeilig", "-# EventHelper"]);
        expect(container(p).accent_color).toBe(0x123456);
        expect(p.flags & MessageFlags.Ephemeral).toBe(MessageFlags.Ephemeral);
    });
});

describe("card parts", () => {
    it("puts its own body of parts between the facts and the buttons: text, a divider, rows", () => {
        const select = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("s:1").setPlaceholder("x").addOptions({ label: "a", value: "a" }));
        const p = card({ title: "Was brauchst du?", facts: [["A", "1"]], parts: ["---", "**Edelsteine**", select, null, "---", "**Tränke**", select.toJSON()], buttons: [btn("Ok")] });
        const types = container(p).components.map((c) => c.type);
        expect(types).toEqual([
            ComponentType.TextDisplay, ComponentType.TextDisplay,
            ComponentType.Separator, ComponentType.TextDisplay, ComponentType.ActionRow,
            ComponentType.Separator, ComponentType.TextDisplay, ComponentType.ActionRow,
            ComponentType.Separator, ComponentType.ActionRow,
        ]);
        expect(texts(p)).toEqual(["## Was brauchst du?", "**A** 1", "**Edelsteine**", "**Tränke**"]);
        expect(container(p).components[4].components[0]).toMatchObject({ type: ComponentType.StringSelect, custom_id: "s:1" });
    });

    it("puts a section part's button on the right of its text; without a button only the text stays", () => {
        const link = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Plan").setURL("https://example.org/p/x");
        const p = card({ parts: [{ section: "**Karazhan**", button: link }, { section: "**Gruul**", button: btn("Go").toJSON() }, { section: "**Maggi**" }, { section: "" }] });
        const comps = container(p).components;
        expect(comps.map((c) => c.type)).toEqual([ComponentType.Section, ComponentType.Section, ComponentType.TextDisplay]);
        expect(comps[0].accessory).toMatchObject({ type: ComponentType.Button, label: "Plan", url: "https://example.org/p/x" });
        expect(comps[1].accessory).toMatchObject({ custom_id: "x:Go" });
        expect(texts(p)).toEqual(["**Karazhan**", "**Gruul**", "**Maggi**"]);
        expect(countComponents(p.components)).toBe(1 + 3 + 3 + 1);
    });
});

describe("cardStack", () => {
    const link = (n) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`L${n}`).setURL(`https://x.test/${n}`);
    const block = (n, extra = {}) => ({ kicker: `K${n}`, title: `T${n}`, text: `x${n}`, facts: [["F", `${n}`]], thumbnail: `https://img.test/${n}.jpg`, color: n, ...extra });

    it("stacks the shared text, one container per block, the buttons and the note in that order", () => {
        const p = cardStack({ text: "Oben", facts: [["Start", "s"]], blocks: [block(1), block(2)], buttons: [link(1)], note: "Fuss" });
        expect(p.flags & MessageFlags.IsComponentsV2).toBeTruthy();
        expect(p).toMatchObject({ content: "", embeds: [], allowedMentions: { parse: [] } });
        expect(p.components.map((c) => c.type)).toEqual([ComponentType.TextDisplay, ComponentType.Container, ComponentType.Container, ComponentType.ActionRow, ComponentType.TextDisplay]);
        expect(p.components[0].content).toBe("Oben\n**Start** s");
        const first = p.components[1];
        expect(first.accent_color).toBe(1);
        expect(first.components[0]).toMatchObject({ type: ComponentType.Section, accessory: { type: ComponentType.Thumbnail, media: { url: "https://img.test/1.jpg" } } });
        expect(first.components[0].components[0].content).toBe("-# K1\n## T1\nx1\n**F** 1");
        expect(p.components[4].content).toBe("-# Fuss");
    });

    it("leaves out an empty top and note, and gives a block without a picture a plain text", () => {
        const p = cardStack({ blocks: [{ title: "Nur" }] });
        expect(p.components).toHaveLength(1);
        expect(p.components[0].accent_color).toBe(KIND_COLORS.raid);
        expect(p.components[0].components[0]).toMatchObject({ type: ComponentType.TextDisplay, content: "## Nur" });
    });

    it("drops every picture when the message would pass Discord's component limit", () => {
        // 1 + 9 x 4 + 3 + 1 = 41 with pictures, 32 without
        const many = Array.from({ length: 9 }, (_, i) => block(i + 1));
        const p = cardStack({ text: "Oben", blocks: many, buttons: [link(1), link(2)], note: "n" });
        expect(countComponents(p.components)).toBeLessThanOrEqual(MAX_COMPONENTS);
        expect(p.components.filter((c) => c.type === ComponentType.Container).every((c) => c.components[0].type === ComponentType.TextDisplay)).toBe(true);
        const few = cardStack({ blocks: many.slice(0, 2) });
        expect(few.components.every((c) => c.components[0].type === ComponentType.Section)).toBe(true);
    });

    it("shares one text budget across all blocks", () => {
        const long = "q".repeat(CARD_TEXT_LIMIT);
        const p = cardStack({ text: long, blocks: [{ text: long }, { text: long }] });
        const all = JSON.stringify(p.components).match(/q+/g).join("");
        expect(all.length).toBeLessThanOrEqual(CARD_TEXT_LIMIT);
    });

    it("cuts a long shared text before any block, so every block title link stays whole", () => {
        const message = "q".repeat(3800);
        const many = Array.from({ length: 8 }, (_, i) => ({
            kicker: `Raid ${i + 1} von 8 · Barrow Deeps`,
            title: `[Softres · Raid ${i + 1}](https://softres.it/raid/abc${i + 1})`,
            text: "Barrow Deeps · 10 Spieler",
            facts: [["Reserviert", `${i + 3}/10`], ["Limit", "2"]],
        }));
        const p = cardStack({ text: message, blocks: many, buttons: [link(1)], note: "Stand 20:00" });
        const texts = JSON.stringify(p.components).match(/"content":"((?:[^"\\]|\\.)*)"/g).map((m) => JSON.parse(m.slice(10)));
        expect(texts.join("").length).toBeLessThanOrEqual(CARD_TEXT_LIMIT);
        const containers = p.components.filter((c) => c.type === ComponentType.Container);
        containers.forEach((c, i) => {
            expect(c.components[0].content).toContain(`## [Softres · Raid ${i + 1}](https://softres.it/raid/abc${i + 1})`);
            expect(c.components[0].content).toContain("**Limit** 2");
        });
        expect(p.components[0].content.endsWith("…")).toBe(true);
        expect(p.components[p.components.length - 1].content).toBe("-# Stand 20:00");
    });

    it("lets blocks that do not fit share the budget fairly, keeping a short head for the shared text", () => {
        const long = "q".repeat(CARD_TEXT_LIMIT);
        const p = cardStack({ text: long, blocks: [{ title: "[A](https://a.test)", text: long }, { title: "[B](https://b.test)", text: long }] });
        expect(p.components[0].content.length).toBeGreaterThanOrEqual(150);
        expect(p.components[1].components[0].content).toContain("## [A](https://a.test)");
        expect(p.components[2].components[0].content).toContain("## [B](https://b.test)");
    });
});

describe("countComponents", () => {
    it("counts nested components and accessories", () => {
        expect(countComponents([{ components: [{ components: [{}], accessory: {} }, {}] }, {}])).toBe(6);
        expect(countComponents()).toBe(0);
    });
});
