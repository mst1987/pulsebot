// The tactics shipped with the bot (Forever boss guides, raidplanProfileDefaults.js): the library marks them quietly as
// "Mitgeliefert", shows and applies them in the reader's language, and the management lists them without an editor.
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RaidplanBoss, RaidplanProfile } from "../../../../api";
import { t } from "../../../../i18n";
import { switchLang } from "../../../../test/i18n";
import { localProfile } from "../../../../lib/raidplan";
import { renderPage } from "../../../../test/render";
import { LibraryModal, ProfilesModal } from "../ProfileModals";

const BOSS: RaidplanBoss = {
    key: "ff-test/chillhowl", instanceId: "ff-test", instanceName: "Testinstanz", name: "Chillhowl", iconUrl: "", mapUrl: "",
    mapSource: "", ownMap: true, instanceMap: false,
};

const TIMING = { kind: "none", from: 0, to: null, text: "" } as unknown as RaidplanProfile["steps"][number]["timing"];

const BUILTIN: RaidplanProfile = {
    id: "def:ff-test/chillhowl", builtin: true, name: "Chillhowl", nameEn: "Chillhowl", category: "Bosskunde", categoryEn: "Boss guide",
    versionId: "forever", bossKey: BOSS.key, targets: [], updatedAt: 0, notes: "Deutsche Notiz", notesEn: "English note",
    steps: [{ id: "s1", action: "swap", participants: ["role:tank"], sentence: "Tanks wechseln bei Frost.", sentenceEn: "Tanks swap on frost.", targets: [], timing: TIMING }],
};

const OWN: RaidplanProfile = {
    id: "p1", name: "Eigene", category: "Bosskunde", versionId: "forever", bossKey: BOSS.key, targets: [], updatedAt: 1, notes: "",
    steps: [{ id: "s1", action: "tank", participants: [], sentence: "Eigener Satz.", targets: [], timing: TIMING }],
};

const NOTE_ONLY: RaidplanProfile = { ...BUILTIN, id: "def:ff-test/other", name: "Nur Notiz", nameEn: "Note only", steps: [] };

describe("localProfile", () => {
    it("keeps German, swaps in English and never passes the English fields on", () => {
        const de = localProfile(BUILTIN, "de");
        expect(de.notes).toBe("Deutsche Notiz");
        expect(de.steps[0].sentence).toBe("Tanks wechseln bei Frost.");
        const en = localProfile(BUILTIN, "en");
        expect(en.category).toBe("Boss guide");
        expect(en.notes).toBe("English note");
        expect(en.steps[0].sentence).toBe("Tanks swap on frost.");
        for (const p of [de, en]) {
            expect(p).not.toHaveProperty("notesEn");
            expect(p.steps[0]).not.toHaveProperty("sentenceEn");
        }
    });

    it("leaves an own profile untouched", () => {
        expect(localProfile(OWN, "en")).toBe(OWN);
    });
});

describe("LibraryModal: shipped tactics", () => {
    afterEach(() => switchLang("de"));
    const base = { open: true, onClose: vi.fn(), bosses: [BOSS], bossKey: BOSS.key, bossName: BOSS.name, canSave: true };

    it("marks only the shipped one as built-in", async () => {
        await switchLang("de");
        renderPage(<LibraryModal {...base} profiles={[BUILTIN, OWN]} onPick={vi.fn()} />);
        expect(screen.getAllByText(t("raidBoard.profile.builtin"))).toHaveLength(1);
        const tile = screen.getByText(t("raidBoard.profile.builtin")).closest(".rp-lib-tile") as HTMLElement;
        expect(within(tile).getByText("Chillhowl")).toBeInTheDocument();
    });

    it("applies the English version for an English reader", async () => {
        await switchLang("en");
        const onPick = vi.fn();
        renderPage(<LibraryModal {...base} profiles={[BUILTIN]} onPick={onPick} />);
        expect(screen.getByText("Built-in")).toBeInTheDocument();
        expect(screen.getByText("Tanks swap on frost.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: t("raidBoard.steps.library.apply") }));
        const picked = onPick.mock.calls[0][0] as RaidplanProfile;
        expect(picked.id).toBe(BUILTIN.id);
        expect(picked.notes).toBe("English note");
        expect(picked.steps[0].sentence).toBe("Tanks swap on frost.");
    });

    it("lets a tactic with a note but no steps be applied", async () => {
        await switchLang("de");
        renderPage(<LibraryModal {...base} profiles={[NOTE_ONLY]} onPick={vi.fn()} />);
        expect(screen.getByRole("button", { name: t("raidBoard.steps.library.apply") })).toBeEnabled();
    });
});

describe("ProfilesModal: shipped tactics", () => {
    it("lists them without an editor, own ones stay editable", () => {
        const limits = { profileName: 40, profileCategory: 30, title: 80, targetsPerBoss: 30, notes: 1000 };
        renderPage(
            <ProfilesModal open onClose={vi.fn()} profiles={[BUILTIN, OWN]} categories={[]} bosses={[BOSS]} bossKey={BOSS.key} draft={null} limits={limits} onChanged={vi.fn()} />,
        );
        const shipped = screen.getByText(t("raidBoard.profile.builtin")).closest("li") as HTMLElement;
        expect(within(shipped).queryByRole("button")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Eigene/ })).toBeInTheDocument();
    });
});
