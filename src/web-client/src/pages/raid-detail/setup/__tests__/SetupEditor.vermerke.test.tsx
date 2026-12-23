// Vermerke in the setup editor (#981): the mark right after a name in the
// groups and on the bench, the reasons on the tile in "Angemeldet", the line in the drawer with the link, the
// count in the head of "Angemeldet" - and nothing of it in an answer without
// the short forms (a raider's, "Ansicht als Raider": the server leaves them out).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../../api/client";
import type { SetupEditorData } from "../../../../api";
import { t } from "../../../../i18n";
import { adminUser, renderPage } from "../../../../test/render";
import { editorData, person, setupCtx } from "../../../../test/fixtures/setupEditor";
import SetupEditor from "../SetupEditor";

vi.mock("../../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../../api/client")>()), get: vi.fn(), send: vi.fn() }));

const BANNED = person("u-ban", "Dunkelmond");
const NOTES: SetupEditorData["vermerke"] = {
    "u-mage": { level: "warning", reasons: { late_signoff: 2 } },
    "u-rogue": { level: "hint", reasons: { loot: 1 } },
    "u-ban": { level: "shadowban", reasons: { behavior: 1 } },
};

let page: SetupEditorData;

beforeEach(() => {
    vi.mocked(client.get).mockImplementation((path: string) => (path.startsWith("/api/raids/setup?")
        ? Promise.resolve(page)
        : Promise.reject({ code: "not_mocked", message: path })));
    vi.mocked(client.send).mockImplementation(() => Promise.resolve(page));
});

async function show(data: SetupEditorData, user = adminUser()) {
    page = data;
    const view = renderPage(<SetupEditor ctx={setupCtx({ user })} />);
    await screen.findByRole("region", { name: t("setup.group.title", { index: 1 }) });
    return view;
}

const group = (index: number) => screen.getByRole("region", { name: t("setup.group.title", { index }) });
const markOf = (summary: string) => t("vermerke.mark.aria", { summary });

describe("the setup editor with notes (#981)", () => {
    it("puts the mark right after the name in a group and on the bench; in \"Angemeldet\" the tile says it under the name", async () => {
        await show(editorData({ vermerke: NOTES, shadowbanInPool: [{ userId: "u-ban", name: "Dunkelmond" }] }, { pool: [BANNED] }));
        const mark = within(group(1)).getByRole("img", { name: markOf("Warnung · Späte Abmeldung ×2") });
        expect(mark.closest(".se-nameline")).toHaveTextContent("Ignis");
        // a slot is a button: the mark is no link inside it
        expect(mark.closest("a")).toBeNull();
        expect(screen.getByRole("img", { name: markOf("Hinweis · Loot") })).toBeInTheDocument();
        const pool = screen.getByRole("region", { name: t("setup.pool.aria") });
        // "Angemeldet": a red tile in its own section, the reasons under the name
        expect(within(pool).getByRole("separator")).toHaveTextContent("Shadowban · 1");
        const tile = within(pool).getByRole("button", { name: /^Dunkelmond .* · Verhalten$/ });
        expect(tile).toHaveClass("se-block-shadowban");
        expect(tile.querySelector(".se-pp-why")).toHaveTextContent("Verhalten");
        expect(mark).not.toHaveTextContent("Warnung");
        // nobody without a note gets a mark
        expect(document.querySelectorAll(".se-nameline .vm-mark")).toHaveLength(2);
    });

    it("counts the shadowbanned in the head of \"Angemeldet\"; a click clears the filter and leads to their tile", async () => {
        const user = userEvent.setup();
        await show(editorData({ vermerke: NOTES, shadowbanInPool: [{ userId: "u-ban", name: "Dunkelmond" }] }, { pool: [BANNED] }));
        const pool = screen.getByRole("region", { name: t("setup.pool.aria") });
        const count = within(pool).getByRole("button", { name: "1 mit Shadowban" });
        expect(count.closest(".se-pp-head")).not.toBeNull();
        expect(count).toHaveAttribute("data-tip", "Dunkelmond");
        expect(count).toHaveAttribute("data-tip-sub", t("vermerke.poolLineTip"));
        await user.type(within(pool).getByRole("searchbox"), "xyz");
        expect(within(pool).queryByRole("button", { name: /^Dunkelmond / })).toBeNull();
        await user.click(count);
        await waitFor(() => expect(within(pool).getByRole("button", { name: /^Dunkelmond / })).toHaveFocus());
        expect(within(pool).getByRole("searchbox")).toHaveValue("");
    });

    it("counts only who stands in the pool: placed by hand they are gone from the head", async () => {
        await show(editorData({ vermerke: NOTES, shadowbanInPool: [{ userId: "u-ban", name: "Dunkelmond" }] }, { pool: [] }));
        expect(document.querySelector(".se-pp-banned")).toBeNull();
    });

    it("shows the level and reasons in the drawer, with the link to the notes", async () => {
        const user = userEvent.setup();
        await show(editorData({ vermerke: NOTES }));
        await user.click(within(group(1)).getByRole("button", { name: /Ignis/ }));
        const panel = screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
        expect(within(panel).getByText(t("vermerke.mark.slotHead"))).toBeInTheDocument();
        expect(within(panel).getByText("Späte Abmeldung ×2")).toBeInTheDocument();
        expect(within(panel).getByRole("link", { name: t("vermerke.mark.open") })).toHaveAttribute("href", "/vermerke?user=u-mage");
    });

    it("says the exact reason with the notes: on the tile and in the drawer", async () => {
        const user = userEvent.setup();
        const note = { id: "n1", level: "warning" as const, reason: "late_signoff" as const, text: "Sagt zehn Minuten vorher ab.", at: Date.UTC(2026, 11, 1, 12), byName: "Varian", expiresAt: null };
        await show(editorData({
            vermerke: NOTES, shadowbanInPool: [{ userId: "u-ban", name: "Dunkelmond" }],
            vermerkeNotes: {
                "u-mage": [note, { ...note, id: "n2", text: "", originName: "Talkgilde" }],
                "u-ban": [{ ...note, id: "n3", level: "shadowban", reason: "behavior", text: "Hat den Raidlead beleidigt." }],
            },
        }, { pool: [BANNED] }));
        const pool = screen.getByRole("region", { name: t("setup.pool.aria") });
        expect(pool.querySelector(".se-pp-why-text")).toHaveTextContent("Hat den Raidlead beleidigt.");
        await user.click(within(group(1)).getByRole("button", { name: /Ignis/ }));
        const panel = screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
        expect(within(panel).getByText("Sagt zehn Minuten vorher ab.")).toBeInTheDocument();
        expect(within(panel).getAllByText(/Varian/)).toHaveLength(2);
        expect(within(panel).getByText(/Talkgilde/)).toBeInTheDocument();
        expect(within(panel).getByRole("link", { name: t("vermerke.mark.open") })).toHaveAttribute("href", "/vermerke?user=u-mage");
    });

    it("draws no mark, no drawer line and no pool line without the short forms", async () => {
        const user = userEvent.setup();
        await show(editorData({}, { pool: [BANNED] }));
        expect(document.querySelector(".vm-mark")).toBeNull();
        expect(document.querySelector(".se-pp-banned")).toBeNull();
        expect(document.querySelector("[class*=se-block-]")).toBeNull();
        await user.click(within(group(1)).getByRole("button", { name: /Ignis/ }));
        const panel = screen.getByRole("complementary", { name: t("setup.person.tip.aria") });
        expect(within(panel).queryByText(t("vermerke.mark.slotHead"))).toBeNull();
    });
});
