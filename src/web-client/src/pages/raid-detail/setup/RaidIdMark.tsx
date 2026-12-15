import type { SetupRaidIdHome, SetupRaidIdTaken } from "../../../api/events/setup";
import { useT } from "../../../i18n";
import { raidIdHomeText, raidIdText } from "./setupText";

/**
 * The quiet mark after a raider's name: the short word "ID" in the editor's
 * warning tone, the full hint in its tooltip. A hint only — the line stays
 * draggable and placeable. Groups and bench; a tile in "Angemeldet" names the
 * other raid under the name (PoolWhy).
 * ID continuation (`home`): the same word in the good tone — the character stood in
 * the raid this event continues and brings its ID along; it wins over `taken`.
 */
export default function RaidIdMark({ taken, home }: { taken: SetupRaidIdTaken | undefined; home?: SetupRaidIdHome }) {
    const t = useT();
    if (home) {
        const text = raidIdHomeText(home);
        return (
            <span className="se-raidid se-raidid-home" role="img" aria-label={text} data-tip={text} data-tip-sub={t("setup.raidId.homeSub")}>
                {t("setup.raidId.short")}
            </span>
        );
    }
    if (!taken) return null;
    const text = raidIdText(taken);
    return (
        <span className="se-raidid" role="img" aria-label={text} data-tip={text} data-tip-sub={t("setup.raidId.sub")}>
            {t("setup.raidId.short")}
        </span>
    );
}
