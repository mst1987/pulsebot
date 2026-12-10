// Event verwalten (#288) in the raid detail: the rules behind the menu and the
// dialogs (src/web-client/src/lib/raids/eventManage.ts), run for real with the real
// `t` (German). The menu and the dialogs are rendered in
// pages/raid-detail/__tests__/RaidDetailPage.manage.test.tsx.
import { describe, expect, it } from "vitest";
import * as lib from "../eventManage";
import type { ManageMenuEntry } from "../eventManage";

const ids = (menu: ManageMenuEntry[]) => menu.map((e) => (e === "sep" ? "|" : e.id));

describe("the manage menu", () => {
    const base = { cancelled: false, signupsClosed: false, isPast: false, logCount: 0 };

    it("lists every action once, the dangerous one last and apart", () => {
        const menu = lib.manageMenu(base);
        expect(ids(menu)).toEqual(["move", "signups", "raider", "|", "notify", "sheet", "softres", "|", "history", "|", "cancel", "delete"]);
        expect(menu.filter((e) => e !== "sep" && e.danger).map((e) => e.id)).toEqual(["cancel", "delete"]);
        // every entry says what it does
        for (const e of menu.filter((x) => x !== "sep")) expect(e.sub.length).toBeGreaterThan(5);
    });

    it("holds the rare things only: what belongs to a step moved into the step bar (#319)", () => {
        // Bearbeiten, Fehlende pingen and Setup öffnen are a step's one deed now
        for (const state of [base, { ...base, isPast: true }]) {
            expect(ids(lib.manageMenu(state))).not.toContain("edit");
            expect(ids(lib.manageMenu(state))).not.toContain("ping");
            expect(ids(lib.manageMenu(state))).not.toContain("setup");
        }
        // …while the three the old progress bar was the only way to live here now
        expect(ids(lib.manageMenu(base))).toEqual(expect.arrayContaining(["notify", "sheet", "softres"]));
        // a past raid gets no signup call anymore, but keeps sheet and softres
        expect(ids(lib.manageMenu({ ...base, isPast: true }))).not.toContain("notify");
    });

    it("offers the softres list only where the loot system uses one", () => {
        expect(ids(lib.manageMenu({ ...base, softres: false }))).not.toContain("softres");
        expect(ids(lib.manageMenu({ ...base, softres: true }))).toContain("softres");
        // an older payload without a loot system keeps the entry
        expect(ids(lib.manageMenu(base))).toContain("softres");
    });

    it("carries the loot system (it left the head) for whoever may change it, right before the softres list", () => {
        expect(ids(lib.manageMenu(base))).not.toContain("lootsystem");
        const menu = lib.manageMenu({ ...base, lootSystem: "Softres" });
        expect(ids(menu)).toEqual(["move", "signups", "raider", "|", "notify", "sheet", "lootsystem", "softres", "|", "history", "|", "cancel", "delete"]);
        const entry = menu.find((e) => e !== "sep" && e.id === "lootsystem");
        expect(entry).toMatchObject({ label: "Lootsystem", danger: false });
        expect(entry !== "sep" && entry?.sub).toContain("Softres");
        expect(lib.lootSystemEntry("Loot-Council + Softres")).toMatchObject({ id: "lootsystem" });
        // a cancelled raid offers no loot system
        expect(ids(lib.manageMenu({ ...base, cancelled: true, lootSystem: "Softres" }))).not.toContain("lootsystem");
    });

    it("offers the raidsheet only where the category plans with a sheet", () => {
        expect(ids(lib.manageMenu({ ...base, sheet: false }))).not.toContain("sheet");
        expect(ids(lib.manageMenu({ ...base, sheet: true }))).toContain("sheet");
        // an older payload without planning keeps the entry
        expect(ids(lib.manageMenu(base))).toContain("sheet");
    });

    it("offers Invite callen with an approved setup — also once the raid started, never when cancelled", () => {
        expect(ids(lib.manageMenu(base))).not.toContain("invite");
        expect(ids(lib.manageMenu({ ...base, invite: true }))).toEqual(["move", "signups", "raider", "|", "invite", "notify", "sheet", "softres", "|", "history", "|", "cancel", "delete"]);
        expect(ids(lib.manageMenu({ ...base, invite: true, isPast: true }))).toContain("invite");
        expect(ids(lib.manageMenu({ ...base, invite: true, cancelled: true }))).not.toContain("invite");
        expect(lib.manageMenu({ ...base, invite: true }).find((e) => e.id === "invite").sub).toContain("/w");
    });

    it("names the groups Invite callen pings from the server's number, 1–5 when it sent none", () => {
        const sub = (inviteGroups?: number) => lib.manageMenu({ ...base, invite: true, inviteGroups }).find((e) => e.id === "invite").sub;
        expect(sub(2)).toBe("Gruppe 1–2 pingen: /w dein Charakter inv");
        expect(sub(8)).toBe("Gruppe 1–8 pingen: /w dein Charakter inv");
        expect(sub(1)).toBe("Gruppe 1 pingen: /w dein Charakter inv");
        expect(sub(undefined)).toBe("Gruppe 1–5 pingen: /w dein Charakter inv");
    });

    it("says in the invite dialog who waits: the groups above the pinged ones and the bench, or only the bench", () => {
        expect(lib.groupRange(1, 1)).toBe("1");
        expect(lib.groupRange(3, 8)).toBe("3–8");
        expect(lib.inviteWhoSub({ inviteGroups: 2, lastGroup: 2 })).toBe("Alle Raider aus Gruppe 1–2 des freigegebenen Setups, du selbst nicht. Die Bank wartet.");
        expect(lib.inviteWhoSub({ inviteGroups: 5, lastGroup: 8 })).toBe("Alle Raider aus Gruppe 1–5 des freigegebenen Setups, du selbst nicht. Gruppe 6–8 und die Bank warten.");
        expect(lib.inviteWhoSub({ inviteGroups: 1, lastGroup: 2 })).toBe("Alle Raider aus Gruppe 1 des freigegebenen Setups, du selbst nicht. Gruppe 2 und die Bank warten.");
        expect(lib.inviteWhoSub({ inviteGroups: 8, lastGroup: 8 })).toMatch(/Gruppe 1–8 .* Die Bank wartet\.$/);
    });

    it("says open or close depending on the state and counts the log", () => {
        expect(lib.manageMenu(base).find((e) => e.id === "signups").label).toBe("Anmeldung schließen");
        expect(lib.manageMenu({ ...base, signupsClosed: true }).find((e) => e.id === "signups").label).toBe("Anmeldung öffnen");
        expect(lib.manageMenu({ ...base, logCount: 3 }).find((e) => e.id === "history").sub).toMatch(/^3 Einträge/);
    });

    it("offers only taking back, the history and deleting for a cancelled event, and nothing time-bound for a past raid", () => {
        expect(ids(lib.manageMenu({ ...base, cancelled: true }))).toEqual(["reopen", "|", "history", "|", "delete"]);
        const past = lib.manageMenu({ ...base, isPast: true });
        expect(ids(past)).toEqual(["raider", "|", "sheet", "softres", "|", "history", "|", "delete"]);
        // a past raid is deleted only with a confirmation, and the entry says what is lost
        expect(past.find((e) => e.id === "delete").sub).toMatch(/Bestätigung.*Anwesenheit/);
    });
});

describe("the dialogs' rules", () => {
    it("reads a start as the Berlin date and time", () => {
        // 2026-09-24 17:30 UTC = 19:30 in Berlin (summer time)
        expect(lib.berlinDateTime(Date.UTC(2026, 8, 24, 17, 30) / 1000)).toEqual({ date: "2026-09-24", time: "19:30" });
        expect(lib.berlinDateTime(0)).toEqual({ date: "", time: "" });
    });

    it("shows what the channel will be called, or why it keeps its name", () => {
        const plan = (channel) => ({ channel: { current: "mi-24-09-ssc-tk", next: "fr-26-09-ssc-tk", rename: true, reason: "", ...channel } });
        expect(lib.moveChannelText(plan({}), true)).toEqual({ value: "#fr-26-09-ssc-tk", sub: "statt #mi-24-09-ssc-tk" });
        expect(lib.moveChannelText(plan({}), false).sub).toMatch(/ausgeschaltet/);
        expect(lib.moveChannelText(plan({ rename: false, next: "mi-24-09-ssc-tk", reason: "Im Kanalnamen ist kein Datum erkennbar — der Name bleibt." }), true))
            .toEqual({ value: "#mi-24-09-ssc-tk", sub: "Im Kanalnamen ist kein Datum erkennbar — der Name bleibt." });
    });

    it("says who hears of a move and what a cancellation does", () => {
        expect(lib.moveNotifyText(22, true)).toBe("Post im Event-Kanal, 22 Angemeldete werden erwähnt.");
        expect(lib.moveNotifyText(22, false)).toMatch(/erfahren es nicht/);
        expect(lib.moveNotifyText(0, true)).toMatch(/Niemand/);
        expect(lib.cancelSummary(18, true, true)).toBe("Nachricht wird als ABGESAGT markiert · DM an 18 Angemeldete · Kanal ins Archiv");
        expect(lib.cancelSummary(18, false, false)).toBe("Nachricht wird als ABGESAGT markiert · keine DM");
        expect(lib.cancelReasonOk("  ")).toBe(false);
        expect(lib.cancelReasonOk("Zu wenig Heiler")).toBe(true);
    });

    it("says what deleting takes along and what stays, and wants a confirmation for a started raid", () => {
        const d = { started: false, cancelled: false, signups: 12, recipients: 10, messages: 2, logs: 0, loot: 0, canNotify: true };
        expect(lib.deleteLines(d)).toEqual({ gone: ["12 Anmeldungen", "Anmelde- und Setup-Nachricht im Kanal"], stays: [] });
        const past = { ...d, started: true, signups: 1, messages: 1, logs: 2, loot: 1, canNotify: false };
        expect(lib.deleteLines(past)).toEqual({ gone: ["1 Anmeldung", "die Anwesenheit dieses Raids", "die Nachricht im Kanal"], stays: ["2 Logs", "1 Loot-Eintrag"] });
        expect(lib.deleteSummary(d, false, false)).toBe("Event wird entfernt · Kanal bleibt");
        expect(lib.deleteSummary(d, true, true)).toBe("Event wird entfernt · DM an 10 Angemeldete · Kanal ins Archiv");
        // no DM where none is offered, even if the switch was left on
        expect(lib.deleteSummary(past, true, false)).toBe("Event wird entfernt · Kanal bleibt");
        expect(lib.deleteReady(null, true)).toBe(false);
        expect(lib.deleteReady(d, false)).toBe(true);
        expect(lib.deleteReady(past, false)).toBe(false);
        expect(lib.deleteReady(past, true)).toBe(true);
    });

    it("finds raiders by Discord name or character and wants raider, character and spec", () => {
        const raiders = [
            { userId: "1", name: "thor", characters: [{ name: "Thorwald" }], signup: null },
            { userId: "2", name: "ysi", characters: [{ name: "Ysolde" }], signup: null },
        ];
        expect(lib.filterRaiders(raiders, "YSO").map((r) => r.userId)).toEqual(["2"]);
        expect(lib.filterRaiders(raiders, "th").map((r) => r.userId)).toEqual(["1"]);
        expect(lib.filterRaiders(raiders, "")).toHaveLength(2);
        expect(lib.raiderInputOk("1", "Thorwald", "Warrior-Protection")).toBe(true);
        expect(lib.raiderInputOk("1", "T", "Warrior-Protection")).toBe(false);
        expect(lib.raiderInputOk("", "Thorwald", "x")).toBe(false);
        expect(lib.orgaStatuses()).toEqual(["signed", "tentative", "late", "bench"]);
        const candidates = { classes: [{ id: "Mage", specs: [{ key: "Mage-Frost" }] }] };
        expect(lib.specsOfClass(candidates, "Mage")).toEqual([{ key: "Mage-Frost" }]);
        expect(lib.specsOfClass(candidates, "")).toEqual([]);
    });
});
