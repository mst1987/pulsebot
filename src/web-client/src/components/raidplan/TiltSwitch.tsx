import { useT } from "../../i18n";
import type { BoardTilt } from "../../lib/raidplan/board/stage3d";

/** The two-way switch "Oben | Schräg" (docs/raidplan/stage3d.md): two labelled buttons, the chosen one filled. State: hooks/useTilt.ts. */
export default function TiltSwitch({ value, onChange }: { value: BoardTilt; onChange: (v: BoardTilt) => void }) {
    const t = useT();
    const btn = (v: BoardTilt) => (
        <button type="button" className={value === v ? "is-on" : ""} aria-pressed={value === v} data-tip={t(`raidBoard.view3d.${v}Tip`)} onClick={() => onChange(v)}>
            {t(`raidBoard.view3d.${v}`)}
        </button>
    );
    return (
        <div className="rp-tiltseg" role="group" aria-label={t("raidBoard.view3d.label")}>
            {btn("top")}{btn("tilt")}
        </div>
    );
}
