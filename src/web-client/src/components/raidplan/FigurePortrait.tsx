// The portrait of a boss or mob icon key (palette, top view): its portrait file, else a crop of its model sprite, else the caller's fallback
// (docs/raidplan/stage3d.md). Each picture that fails to load hands over to the next (most Forever mobs have no portrait file, only a model).
import { useState, type ReactNode } from "react";
import { portraitSources, type ModelMeta } from "../../lib/raidplan/board/stage3d";

export default function FigurePortrait({ iconKey, models, fallback, className, size }: {
    iconKey: string;
    models: Record<string, ModelMeta>;
    /** shown when no picture is left (the built-in enemy symbol, a spell icon) */
    fallback: ReactNode;
    className?: string;
    size?: number;
}) {
    const sources = portraitSources(iconKey, models);
    // the failed pictures are remembered by url: a model that arrives later adds a source without starting over
    const [failed, setFailed] = useState<string[]>([]);
    const src = sources.find((s) => failed.indexOf(s.url) < 0);
    if (!src) return <>{fallback}</>;
    const cls = `${className || ""}${src.crop ? " rp-portrait-crop" : ""}`.trim();
    return (
        <img
            key={src.url} className={cls || undefined} src={src.url} alt="" width={size} height={size} draggable={false}
            onError={() => setFailed((f) => (f.indexOf(src.url) < 0 ? [...f, src.url] : f))}
        />
    );
}
