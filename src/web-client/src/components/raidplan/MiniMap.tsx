import { useRef, type PointerEvent, type CSSProperties } from "react";
import { visibleRect, type BoardView } from "../../lib/raidplan/board/boardView";

/**
 * A small overview of the whole picture with a rectangle for what the frame shows now (when zoomed in): a click or a drag on it moves the view there.
 * The map is drawn without the objects; the frame and the mini map share the picture's aspect (`ky`: the picture's height share of a taller frame, boardView.ts).
 */
export default function MiniMap({ mapUrl, view, ky = 1, onCenter, label }: { mapUrl: string; view: BoardView; ky?: number; onCenter: (cx: number, cy: number) => void; label: string }) {
    const box = useRef<HTMLDivElement>(null);
    const at = (e: PointerEvent<HTMLDivElement>) => {
        const r = box.current ? box.current.getBoundingClientRect() : null;
        if (!r || !r.width || !r.height) return;
        onCenter(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
    };
    const v = visibleRect(view, ky);
    return (
        <div
            className="rp-minimap" ref={box} role="img" aria-label={label} data-tip={label}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
            onPointerMove={(e) => { if (e.buttons === 1) at(e); }}
        >
            {mapUrl ? <img src={mapUrl} alt="" draggable={false} /> : <div className="rp-minimap-grid" />}
            <span className="rp-minimap-view" style={{ "--rp-x": `${v.x * 100}%`, "--rp-y": `${v.y * 100}%`, "--rp-w": `${v.w * 100}%`, "--rp-h": `${v.h * 100}%` } as CSSProperties} />
        </div>
    );
}
