// "Charakter bearbeiten": aus den Logs wählen (ähnliche Namen zuerst) oder von
// Hand ändern — und was der Dialog dann an `onSave` gibt.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { GameClass, GameSpec, LogCharacterSuggestion, ProfileCharacter } from "../../../api";
import { t } from "../../../i18n";
import EditCharacterDialog from "../EditCharacterDialog";

function spec(classId: string, id: string, label: string, role: GameSpec["role"]): GameSpec {
    return { key: `${classId}-${id}`, id, classId, label, role, buffRole: "caster", icon: `icon_${id}`, canTank: role === "tank", canHeal: role === "healer" };
}

const CLASSES: GameClass[] = [
    { id: "Druid", label: "Druide", color: "#ff7d0a", icon: "classicon_druid", specs: [spec("Druid", "Guardian", "Wächter", "tank"), spec("Druid", "Restoration", "Wiederherstellung", "healer")] },
    { id: "Shaman", label: "Schamane", color: "#0070de", icon: "classicon_shaman", specs: [spec("Shaman", "Restoration", "Wiederherstellung", "healer")] },
];

const GENTLE: ProfileCharacter = {
    key: "gentle", name: "Gentle", versionId: "tbc", realm: "", className: "Druid", source: "manual", armory: null, armoryUrl: "",
    specs: [{ key: "Druid-Restoration", gear: "ready", label: "Wiederherstellung", specId: "Restoration", role: "healer", icon: "icon_Restoration", canTank: false, canHeal: true, logs: { status: "unknown", reports: 0 } }],
    canOfftank: false, canHeal: true, suggested: { canOfftank: false, canHeal: true }, possible: { canOfftank: true, canHeal: true }, claimedBy: [],
};

const LOGGED: LogCharacterSuggestion[] = [
    { character: "Gentlê", className: "Druid", specKey: "Druid-Restoration", reports: 4, lastSeen: 0, match: "similar", claimedBy: [] },
    { character: "Zeta", className: "Shaman", specKey: "", reports: 1, lastSeen: 0, match: "", claimedBy: [] },
];

function renderDialog(over: Partial<Parameters<typeof EditCharacterDialog>[0]> = {}) {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const loadLog = vi.fn().mockResolvedValue({ characters: LOGGED });
    render(<EditCharacterDialog character={GENTLE} classes={CLASSES} loadLog={loadLog} onSave={onSave} onClose={() => undefined} {...over} />);
    return { onSave, loadLog, user: userEvent.setup() };
}

describe("EditCharacterDialog", () => {
    it("öffnet mit „Aus den Logs“: ähnlich geschriebene Namen markiert, ein Klick ordnet zu", async () => {
        const { user, onSave, loadLog } = renderDialog();
        const row = (await screen.findByText("Gentlê")).closest(".pf-logrow") as HTMLElement;
        expect(loadLog).toHaveBeenCalledWith("");
        expect(within(row).getByText(t("profile.add.matchSimilar"))).toBeInTheDocument();
        await user.click(within(row).getByRole("button", { name: t("profile.edit.pick") }));
        expect(onSave).toHaveBeenCalledWith({ fromLog: "Gentlê" });
        // a new name is announced before it is saved
        expect(screen.getByText(t("profile.edit.renameHint", { from: "Gentle" }))).toBeInTheDocument();
    });

    it("von Hand: schickt nur, was sich geändert hat", async () => {
        const { user, onSave } = renderDialog();
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        const save = screen.getByRole("button", { name: t("profile.edit.save") });
        expect(save).toBeDisabled();
        const name = screen.getByLabelText(t("profile.add.name"));
        await user.clear(name);
        await user.type(name, "Blattwerk");
        await user.type(screen.getByLabelText(t("profile.add.realm")), "Thunderstrike");
        await user.click(save);
        expect(onSave).toHaveBeenCalledWith({ name: "Blattwerk", realm: "Thunderstrike" });
    });

    it("eine andere Klasse fängt mit neuen Specs an", async () => {
        const { user, onSave } = renderDialog();
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        await user.click(screen.getByRole("button", { name: /Schamane|Shaman/ }));
        expect(screen.getByText(t("profile.edit.classHint"))).toBeInTheDocument();
        const specs = screen.getByRole("group", { name: t("profile.add.specs") });
        expect(within(specs).getAllByRole("button").every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
        await user.click(within(specs).getByRole("button", { name: /Wiederherstellung|Restoration/ }));
        await user.click(screen.getByRole("button", { name: t("profile.edit.save") }));
        expect(onSave).toHaveBeenCalledWith({ className: "Shaman", specs: ["Shaman-Restoration"] });
    });

    it("zeigt die Absage des Servers und bleibt offen", async () => {
        const onSave = vi.fn().mockRejectedValue(Object.assign(new Error("Nerathil steht schon in diesem Profil."), { code: "taken" }));
        const { user } = renderDialog({ onSave });
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        await user.type(screen.getByLabelText(t("profile.add.name")), "x");
        await user.click(screen.getByRole("button", { name: t("profile.edit.save") }));
        expect(await screen.findByText("Nerathil steht schon in diesem Profil.")).toBeInTheDocument();
    });

    it("mit Nachnamen-Version (Forever): Vor- und Nachname getrennt, wieder zusammengesetzt", async () => {
        const { user, onSave } = renderDialog({ character: { ...GENTLE, key: "forever~bo res", name: "Bo Res", versionId: "forever" }, lastName: true });
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        expect(screen.getByLabelText(t("profile.add.firstName"))).toHaveValue("Bo");
        const last = screen.getByLabelText(t("profile.add.lastName"));
        expect(last).toHaveValue("Res");
        await user.type(last, "t");
        await user.click(screen.getByRole("button", { name: t("profile.edit.save") }));
        expect(onSave).toHaveBeenCalledWith({ name: "Bo Rest" });
    });

    it("mit Nachnamen-Version: Umbenennen ohne Nachnamen geht nicht, ein alter Charakter ohne Nachnamen bleibt bearbeitbar", async () => {
        const { user } = renderDialog({ character: { ...GENTLE, key: "forever~bo res", name: "Bo Res", versionId: "forever" }, lastName: true });
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        await user.clear(screen.getByLabelText(t("profile.add.lastName")));
        expect(screen.getByRole("button", { name: t("profile.edit.save") })).toBeDisabled();
    });

    it("lässt bei einem Forever-Charakter ohne Nachnamen die übrigen Felder speicherbar", async () => {
        const { user, onSave } = renderDialog({ character: { ...GENTLE, key: "forever~bo", name: "Bo", versionId: "forever" }, lastName: true });
        await user.click(screen.getByRole("radio", { name: t("profile.edit.wayManual") }));
        await user.type(screen.getByLabelText(t("profile.add.realm")), "Thunderstrike");
        await user.click(screen.getByRole("button", { name: t("profile.edit.save") }));
        expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ realm: expect.stringContaining("Thunderstrike") }));
        expect(onSave.mock.calls[0][0]).not.toHaveProperty("name");
    });

    it("ist ohne Charakter zu", () => {
        render(<EditCharacterDialog character={null} classes={CLASSES} loadLog={vi.fn()} onSave={vi.fn()} onClose={() => undefined} />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

describe("EditCharacterDialog: über die Armory (nur die Orga)", () => {
    const HIT = { state: "found" as const, name: "Gentleowl", realm: "", level: 70, itemLevel: 110, guild: "Pulse", className: "Druid", armoryUrl: "https://armory.test/gentleowl" };
    async function ask(found: object | Error, q = "gentleowl") {
        const checkArmory = found instanceof Error ? vi.fn().mockRejectedValue(found) : vi.fn().mockResolvedValue(found);
        const view = renderDialog({ checkArmory, armoryFirst: true });
        await view.user.type(screen.getByLabelText(t("profile.edit.armoryField")), `${q}{Enter}`);
        expect(checkArmory).toHaveBeenCalledWith(q);
        return view;
    }

    it("gibt es nur mit `checkArmory`", () => {
        renderDialog();
        expect(screen.queryByRole("radio", { name: t("profile.edit.wayArmory") })).not.toBeInTheDocument();
    });

    it("zeigt den gefundenen Charakter und übernimmt ihn erst auf Klick", async () => {
        const { user, onSave } = await ask(HIT);
        expect(await screen.findByText("Gentleowl")).toBeInTheDocument();
        expect(onSave).not.toHaveBeenCalled();
        await user.click(screen.getByRole("button", { name: t("profile.edit.pick") }));
        expect(onSave).toHaveBeenCalledWith({ fromArmory: "gentleowl" });
    });

    it("übernimmt keinen mit anderer Klasse", async () => {
        await ask({ ...HIT, className: "Shaman" });
        expect(await screen.findByText(t("profile.edit.armoryOtherClass"))).toBeInTheDocument();
        expect(screen.getByRole("button", { name: t("profile.edit.pick") })).toBeDisabled();
    });

    it("sagt, wenn es ihn nicht gibt oder der Link keinen Charakter hat", async () => {
        await ask({ ...HIT, state: "not_found", name: "Niemand" }, "niemand");
        expect(await screen.findByText(t("profile.edit.armoryNone", { name: "Niemand" }))).toBeInTheDocument();
    });

    it("zeigt den Fehler am Feld", async () => {
        await ask(new Error("Kein Charakter im Link."), "x.de/y");
        expect(await screen.findByRole("alert")).toHaveTextContent("Kein Charakter im Link.");
    });

    it("bietet bei stummer Armory den ungeprüften Namen an", async () => {
        const { user, onSave } = await ask({ ...HIT, state: "unavailable", className: "" });
        await user.click(await screen.findByRole("button", { name: t("profile.edit.armoryTakeName", { name: "Gentleowl" }) }));
        expect(onSave).toHaveBeenCalledWith({ name: "Gentleowl" });
    });

    it("übernimmt bei stummer Armory auch denselben Namen auf einem anderen Realm", async () => {
        const name = GENTLE.name;
        const { user, onSave } = await ask({ ...HIT, name, state: "unavailable", className: "", realm: "spineshatter" });
        await user.click(await screen.findByRole("button", { name: t("profile.edit.armoryTakeName", { name }) }));
        expect(onSave).toHaveBeenCalledWith({ name, realm: "spineshatter" });
    });
});
