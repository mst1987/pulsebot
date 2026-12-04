import type { SetupRaidIdTaken } from "../../../api/events/setup";
import { useT } from "../../../i18n";
import { raidIdText, raidIdWord } from "./setupText";

/**
 * The quiet mark after a raider's name: the short word "ID" in the editor's
 * warning tone, the full hint in its tooltip. A hint only — the line stays
 * draggable and placeable. `word`: where the line has room ("Angemeldet") the
 * day of the other raid stands beside it ("ID Fr 11.12.").
 */
export default function RaidIdMark({ taken, word = false }: { taken: SetupRaidIdTaken | undefined; word?: boolean }) {
    const t = useT();
    if (!taken) return null;
    const text = raidIdText(taken);
    return (
        <span className="se-raidid" role="img" aria-label={text} data-tip={text} data-tip-sub={t("setup.raidId.sub")}>
            {t("setup.raidId.short")}
            {word && <span className="se-raidid-word"> {raidIdWord(taken)}</span>}
        </span>
    );
}
