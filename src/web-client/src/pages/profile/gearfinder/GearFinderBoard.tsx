import { useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "../../../components/ui/icons/icons";
import { useLang, useT, type TFunction } from "../../../i18n";
import type { CapInfo } from "../../../lib/gearfinder/caps";
import { changedStats, formatNumber, formatSigned, itemName, localText, statMeaning } from "../../../lib/gearfinder/format";
import type { GearFinderItem } from "../../../api";
import type { Comparison, SlotRow, Upgrade } from "../../../lib/gearfinder/compare";
import GearItem from "./GearItem";

// Variant C "Vergleich zuerst": one row per slot, biggest gain first. A row with
// an upgrade opens to the stat difference, what it does to the caps and the
// further upgrades of the slot. Rings and trinkets compare with the weaker piece.

const PAIRED = new Set(["finger", "trinket"]);

function Worn({ row }: { row: SlotRow }) {
    const t = useT();
    // The reference is what an upgrade replaces: null for a free ring or trinket slot (shown as empty, not as the
    // other piece), the two-hander for the off hand next to one.
    const piece = row.reference;
    const item = <GearItem item={piece?.item ?? null} missingId={piece && !piece.item ? piece.itemId : undefined} />;
    if (PAIRED.has(row.group) && row.worn.length > 1) {
        return <span className="gf-worn-paired" data-tip={t("gearfinder.weaker")}>{item}</span>;
    }
    if (PAIRED.has(row.group) && row.worn.length === 1) {
        return <span className="gf-worn-paired" data-tip={t("gearfinder.secondFree")}>{item}</span>;
    }
    if (row.group === "offhand" && piece && row.worn.length === 0) {
        return <span className="gf-worn-paired" data-tip={t("gearfinder.twoHandWorn")}>{item}</span>;
    }
    return item;
}

/** "mit Schild …" / "mit Waffe …": the piece for the other hand an upgrade against a two-hander counts with. */
function partnerNote(t: TFunction, lang: string, partner: GearFinderItem | null): string | undefined {
    if (!partner) return undefined;
    const name = itemName(partner, lang);
    if (partner.slot === "shield") return t("gearfinder.withShield", { name });
    if (partner.slot === "offhand" || partner.slot === "holdable") return t("gearfinder.withOffhand", { name });
    return t("gearfinder.withWeapon", { name });
}

function UpgradeItem({ up }: { up: Upgrade }) {
    const t = useT();
    const lang = useLang();
    return <GearItem item={up.item} note={partnerNote(t, lang, up.partner)} />;
}

function capText(lang: string, c: CapInfo, value: number): string {
    return c.key === "defense" ? formatNumber(value, lang, 0) : `${formatNumber(value, lang)} %`;
}

function Detail({ row }: { row: SlotRow }) {
    const t = useT();
    const lang = useLang();
    const changes = changedStats(row.diff);
    const caps = row.capsAfter
        .map((after, i) => ({ before: row.capsBefore[i], after }))
        .filter(({ before, after }) => before && before.value !== after.value);
    const effects = (row.best?.item.effects ?? []).filter((e) => !e.asStat);
    return (
        <div className="gf-detail">
            <div className="gf-detail-part">
                <h4>{t("gearfinder.detail.stats")}</h4>
                {changes.length === 0
                    ? <p className="gf-quiet">{t("gearfinder.detail.noDiff")}</p>
                    : (
                        <ul className="gf-changes">
                            {changes.map(([key, v]) => {
                                const meaning = statMeaning(key, v);
                                return (
                                    <li key={key} className={v > 0 ? "gf-up" : "gf-down"}>
                                        {t("gearfinder.statChange", { value: formatSigned(v, lang), name: t(`gearfinder.stat.${key}`) })}
                                        {meaning !== null && (
                                            <span className="gf-quiet">
                                                {" · "}
                                                {t(`gearfinder.hint.${key}`, { value: formatSigned(meaning, lang, 2) })}
                                            </span>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
            </div>
            {caps.length > 0 && (
                <div className="gf-detail-part">
                    <h4>{t("gearfinder.detail.caps")}</h4>
                    <ul className="gf-changes">
                        {caps.map(({ before, after }) => (
                            <li key={after.key} className={after.state === "capped" && before.state !== "capped" ? "gf-up" : undefined}>
                                {t("gearfinder.caps.change", {
                                    name: t(`gearfinder.caps.${after.key}`),
                                    from: capText(lang, before, before.value),
                                    to: capText(lang, after, after.value),
                                })}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {effects.length > 0 && (
                <div className="gf-detail-part">
                    <h4>{t("gearfinder.detail.effects")}</h4>
                    <ul className="gf-changes">
                        {effects.map((e, i) => (
                            <li key={i} data-tip={e.proc || e.conditional ? t("gearfinder.proc") : undefined}>
                                {localText(e.text, lang)}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            <div className="gf-detail-part">
                <h4>{t("gearfinder.detail.more")}</h4>
                {row.more.length === 0
                    ? <p className="gf-quiet">{t("gearfinder.detail.noMore")}</p>
                    : (
                        <ul className="gf-more">
                            {row.more.map((u) => (
                                <li key={u.item.id}>
                                    <UpgradeItem up={u} />
                                    <span className="gf-gain">{t("gearfinder.gain", { value: formatNumber(u.gain, lang) })}</span>
                                </li>
                            ))}
                        </ul>
                    )}
            </div>
        </div>
    );
}

function Row({ row }: { row: SlotRow }) {
    const t = useT();
    const lang = useLang();
    const [open, setOpen] = useState(false);
    const slot = t(`gearfinder.slot.${row.group}`);
    const cells = (
        <>
            <span className="gf-cell gf-cell-slot">{slot}</span>
            <span className="gf-cell gf-cell-worn"><Worn row={row} /></span>
            <span className="gf-cell gf-cell-best">
                {row.best ? <UpgradeItem up={row.best} /> : <span className="gf-quiet">{t("gearfinder.noUpgrade")}</span>}
            </span>
            <span className="gf-cell gf-cell-gain">
                {row.best && <span className="gf-gain">{t("gearfinder.gain", { value: formatNumber(row.best.gain, lang) })}</span>}
                {row.best && (open ? <ChevronUpIcon /> : <ChevronDownIcon />)}
            </span>
        </>
    );
    if (!row.best) return <li className="gf-row gf-row-none">{cells}</li>;
    // The whole line opens the detail, but the item names are Wowhead links (their tooltip): a link may
    // not sit inside a button, so the button lies under the cells as the line's surface and the links
    // (and the worn pair's tip) sit above it (styles/gearfinder.css .gf-row-line).
    return (
        <li className={`gf-row${open ? " gf-row-open" : ""}`}>
            <div className="gf-row-line">
                <button type="button" className="gf-row-btn" aria-expanded={open} aria-label={t("gearfinder.detail.rowLabel", { slot })}
                    onClick={() => setOpen(!open)} />
                {cells}
            </div>
            {open && <Detail row={row} />}
        </li>
    );
}

export default function GearFinderBoard({ comparison }: { comparison: Comparison }) {
    const t = useT();
    return (
        <div className="gf-board">
            <div className="gf-board-head" aria-hidden="true">
                <span>{t("gearfinder.col.slot")}</span>
                <span>{t("gearfinder.col.worn")}</span>
                <span>{t("gearfinder.col.best")}</span>
                <span data-tip={t("gearfinder.col.gainTip")}>{t("gearfinder.col.gain")}</span>
            </div>
            <ul className="gf-rows">
                {comparison.rows.map((row) => <Row key={row.group} row={row} />)}
            </ul>
        </div>
    );
}
