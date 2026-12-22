import { useT } from "../../i18n";
import { formatDate } from "../../lib/format";
import type { VermerkNote } from "../../api/roster/vermerke";
import LevelMark from "./LevelMark";
import ReasonIcon from "./ReasonIcon";

/**
 * The notes of one raider with what is written in them, the weightiest first: level, reason,
 * the text, who and when. For the setup editor (the peek and the raider panel), only where the
 * answer carried the notes (area "vermerke"). `max`: the peek shows the first few and says how
 * many are left.
 */
export default function NoteList({ notes, max = 0 }: { notes: VermerkNote[]; max?: number }) {
    const t = useT();
    const shown = max > 0 ? notes.slice(0, max) : notes;
    const rest = notes.length - shown.length;
    return (
        <ul className="nm-notes">
            {shown.map((n) => (
                <li key={n.id}>
                    <span className="nm-note-head"><LevelMark level={n.level} size={15} /><ReasonIcon reason={n.reason} withWord size={15} /></span>
                    <span className={`nm-note-text${n.text ? "" : " nm-note-none"}`}>{n.text || t("vermerke.drawer.noText")}</span>
                    <span className="nm-note-meta">
                        {[
                            t("vermerke.drawer.by", { name: n.byName || "?", date: formatDate(n.at) }),
                            n.originName !== undefined ? t("vermerke.drawer.fromServer", { server: n.originName || t("vermerke.drawer.otherServer") }) : "",
                            n.expiresAt ? t("vermerke.drawer.expires", { date: formatDate(n.expiresAt) }) : "",
                        ].filter(Boolean).join(" · ")}
                    </span>
                </li>
            ))}
            {rest > 0 && <li className="nm-note-meta">{t("vermerke.mark.moreNotes", { count: rest })}</li>}
        </ul>
    );
}
