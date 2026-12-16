// A raid that continues raid A in the same raid ID says so in the small line above its title:
// "Fortsetzung von <Titel> · <Tag>", the title a link to raid A's detail page.
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RaidDetailData } from "../../../api";
import { t } from "../../../i18n";
import { eventTimeParts } from "../../../lib/format";
import { renderPage } from "../../../test/render";
import { raidDetail } from "../../../test/fixtures/raidDetail";
import RaidDetailHero from "../RaidDetailHero";

const START = Date.UTC(2026, 11, 10, 18, 30) / 1000;

function show(data: RaidDetailData) {
    renderPage(<RaidDetailHero data={data} orga={false} onStep={vi.fn()} onPrimary={vi.fn()} primaryRunning={false} />);
}

describe("the continuation line in the raid head", () => {
    it("names raid A with its day and links to it", () => {
        show(raidDetail({ continuation: { id: "raid a/1", title: "Barrow Deeps", startTime: START, raidNo: 1 } }));
        const link = screen.getByRole("link", { name: "Barrow Deeps" });
        expect(link).toHaveAttribute("href", "/raids/detail?event=raid%20a%2F1");
        const line = link.closest(".rd-hero-group")!;
        const when = eventTimeParts(START)!;
        expect(line).toHaveTextContent(t("raidDetail.hero.continuationOf"));
        expect(line).toHaveTextContent(`${when.weekday} ${when.day} ${when.month}`);
        expect(line).toHaveAttribute("data-tip", t("raidDetail.hero.continuationTip", { title: "Barrow Deeps" }));
    });

    it("shows the line even without a category", () => {
        show(raidDetail({ categoryName: "", raidGroup: null, continuation: { id: "a1", title: "", startTime: START, raidNo: 0 } }));
        expect(screen.getByRole("link", { name: t("raidDetail.hero.noTitle") })).toHaveAttribute("href", "/raids/detail?event=a1");
    });

    it("is absent for a raid that continues nothing", () => {
        show(raidDetail({ continuation: null }));
        expect(screen.queryByText(t("raidDetail.hero.continuationOf"))).not.toBeInTheDocument();
    });
});
