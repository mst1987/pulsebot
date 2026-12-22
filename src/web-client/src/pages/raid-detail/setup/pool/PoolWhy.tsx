import { Fragment, type ReactNode } from "react";
import LevelMark from "../../../../components/vermerke/LevelMark";
import type { PoolPart } from "./poolTile";

/**
 * The second line of a tile in "Angemeldet": only what sets this raider apart
 * (poolTile.poolParts) - the note's reasons, the raid their ID went to, the state
 * of somebody who stands in a section of their own, "2. Char von …". Plain text
 * without tooltips of its own: the peek beside the tile says the rest. Nobody
 * special has no second line. What is written in a note stands on a line of its own.
 */
export default function PoolWhy({ parts }: { parts: PoolPart[] }) {
    if (!parts.length) return null;
    const lines = parts.filter((p) => p.line);
    return (
        <span className="se-pp-why">
            {parts.filter((p) => !p.line).map((p, i) => {
                const text: ReactNode = <span className={p.className} data-tip={p.tip}>{p.text}</span>;
                return (
                    <Fragment key={p.key}>
                        {i > 0 && " · "}
                        {p.level && <span className="se-pp-why-icon" aria-hidden="true"><LevelMark level={p.level} iconOnly size={13} /></span>}
                        {text}
                    </Fragment>
                );
            })}
            {lines.map((p) => <span key={p.key} className={p.className}>{p.text}</span>)}
        </span>
    );
}
