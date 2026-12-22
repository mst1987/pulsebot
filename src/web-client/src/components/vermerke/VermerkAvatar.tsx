import { initialsOf } from "../../lib/discord/serverRoles";
import "../../styles/vermerke.css";

/** The Discord picture beside a name, the initials while the bot does not know one. Decoration: the name stands beside it. */
export default function VermerkAvatar({ name, url, large = false }: { name: string; url?: string; large?: boolean }) {
    return (
        <span className={`vmk-av${large ? " vmk-av-lg" : ""}`} aria-hidden="true">
            {url ? <img src={url} alt="" loading="lazy" /> : initialsOf(name)}
        </span>
    );
}
