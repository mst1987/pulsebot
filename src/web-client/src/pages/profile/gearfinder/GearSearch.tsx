import { useMemo } from "react";
import type { GearFinderItem } from "../../../api";
import { Button, DataTable, Segment, Switch, type Column } from "../../../components/ui";
import { tOr, useLang, useT } from "../../../i18n";
import { SLOT_GROUPS, isTwoHand, type GearContext, type SlotGroup } from "../../../lib/gearfinder/compare";
import { formatNumber, itemName } from "../../../lib/gearfinder/format";
import {
    DEFAULT_FILTERS, DEFENSIVE_COLUMNS, ITEM_TYPES, OFFENSIVE_COLUMNS, restoreFilters, searchItems,
    type ItemType, type SearchFilters, type SearchRow,
} from "../../../lib/gearfinder/search";
import { STAT_KEYS, type StatKey } from "../../../lib/gearfinder/stats";
import { EFFECT_CATS, type EffectCat } from "../../../lib/gearfinder/weights";
import { usePersistedState } from "../../../lib/ui/persistedState";
import { useTableSort } from "../../../lib/ui/tableSort";
import GearItem from "./GearItem";

// "Alle Gegenstände durchsuchen" (variant A of the canvas): filters on top, one
// sortable table below. The stat columns switch between defensive and offensive,
// so the table never needs more than about ten columns.

type SortKey = "name" | "ilvl" | "slot" | "gain" | StatKey;
type View = "def" | "off";

const SORT_DEFAULTS = Object.fromEntries([
    ["name", "asc"], ["ilvl", "desc"], ["slot", "asc"], ["gain", "desc"],
    ...STAT_KEYS.map((k) => [k, "desc"]),
]) as Record<SortKey, "asc" | "desc">;

const QUALITIES = [0, 1, 2, 3, 4, 5];
const toInt = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

export default function GearSearch({ ctx, items }: { ctx: GearContext; items: GearFinderItem[] }) {
    const t = useT();
    const lang = useLang();
    const [storedFilters, setFilters] = usePersistedState<SearchFilters>("gearfinder-search-filters", DEFAULT_FILTERS);
    // A filter set stored by an older build (or edited by hand) may lack fields or hold wrong types.
    const filters = useMemo(() => restoreFilters(storedFilters), [storedFilters]);
    const [view, setView] = usePersistedState<View>("gearfinder-search-view", "def");
    const sort = useTableSort<SortKey>("gearfinder-search-sort", SORT_DEFAULTS, "gain", "desc");
    const rows = useMemo(() => searchItems(ctx, items, filters), [ctx, items, filters]);
    const set = <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => setFilters({ ...filters, [key]: value });
    const slotOrder = useMemo(() => new Map(SLOT_GROUPS.map((g, i) => [g, i])), []);

    const statCols = view === "def" ? DEFENSIVE_COLUMNS : OFFENSIVE_COLUMNS;
    const columns: Column<SearchRow, SortKey>[] = [
        {
            id: "name",
            label: t("gearfinder.col.item"),
            sortKey: "name",
            cell: (r) => (
                <GearItem
                    item={r.item}
                    note={r.worn
                        ? t("gearfinder.search.worn")
                        : r.item.closed
                            ? t("gearfinder.search.closedNote", { source: tOr(`gearfinder.source.${r.item.closed}`, r.item.closed) })
                            : isTwoHand(r.item) && ctx.profile.shieldTank ? t("gearfinder.twoHand") : undefined}
                />
            ),
        },
        { id: "ilvl", label: t("gearfinder.col.ilvl"), sortKey: "ilvl", className: "num", cell: (r) => r.item.ilvl },
        { id: "slot", label: t("gearfinder.col.slot"), sortKey: "slot", cell: (r) => t(`gearfinder.slot.${r.group}`) },
        {
            id: "gain",
            label: t("gearfinder.col.gain"),
            sortKey: "gain",
            tip: t("gearfinder.col.gainTip"),
            className: "num",
            cell: (r) => {
                if (r.gain === null) return <span className="gf-quiet" data-tip={t("gearfinder.twoHandTip")}>{"–"}</span>;
                if (r.gain > 0) return <span className="gf-up">{t("gearfinder.gain", { value: formatNumber(r.gain, lang) })}</span>;
                if (r.gain < 0) return <span className="gf-down">{t("gearfinder.loss", { value: formatNumber(r.gain, lang) })}</span>;
                return <span className="gf-quiet">0</span>;
            },
        },
        ...statCols.map((key): Column<SearchRow, SortKey> => ({
            id: key,
            label: t(`gearfinder.statShort.${key}`),
            tip: t(`gearfinder.stat.${key}`),
            sortKey: key,
            className: "num",
            cell: (r) => (r.stats[key] ? formatNumber(r.stats[key]!, lang) : <span className="gf-quiet">{"–"}</span>),
        })),
    ];

    const sortValue = (r: SearchRow, key: SortKey): string | number => {
        switch (key) {
        case "name": return itemName(r.item, lang).toLowerCase();
        case "ilvl": return r.item.ilvl;
        case "slot": return slotOrder.get(r.group) ?? 99;
        case "gain": return r.gain ?? -1e9;
        default: return r.stats[key] ?? 0;
        }
    };

    return (
        <div className="gf-search">
            <div className="gf-filters">
                <label className="gf-filter gf-filter-text">
                    <span>{t("gearfinder.search.text")}</span>
                    <input className="inp-sm" type="search" value={filters.text} placeholder={t("gearfinder.search.textPh")} onChange={(e) => set("text", e.target.value)} />
                </label>
                <label className="gf-filter">
                    <span>{t("gearfinder.search.slot")}</span>
                    <select className="sel-sm" value={filters.group} onChange={(e) => set("group", e.target.value as SlotGroup | "")}>
                        <option value="">{t("gearfinder.search.allSlots")}</option>
                        {SLOT_GROUPS.map((g) => <option key={g} value={g}>{t(`gearfinder.slot.${g}`)}</option>)}
                    </select>
                </label>
                <label className="gf-filter">
                    <span>{t("gearfinder.search.type")}</span>
                    <select className="sel-sm" value={filters.type} onChange={(e) => set("type", e.target.value as ItemType | "")}>
                        <option value="">{t("gearfinder.search.allTypes")}</option>
                        {ITEM_TYPES.map((k) => <option key={k} value={k}>{t(`gearfinder.type.${k}`)}</option>)}
                    </select>
                </label>
                <label className="gf-filter gf-filter-num">
                    <span>{t("gearfinder.search.ilvlMin")}</span>
                    <input className="inp-sm" type="number" min={0} inputMode="numeric" value={filters.ilvlMin || ""} onChange={(e) => set("ilvlMin", toInt(e.target.value))} />
                </label>
                <label className="gf-filter gf-filter-num">
                    <span>{t("gearfinder.search.ilvlMax")}</span>
                    <input className="inp-sm" type="number" min={0} inputMode="numeric" value={filters.ilvlMax || ""} onChange={(e) => set("ilvlMax", toInt(e.target.value))} />
                </label>
                <label className="gf-filter">
                    <span>{t("gearfinder.search.quality")}</span>
                    <select className="sel-sm" value={filters.qualityMin} onChange={(e) => set("qualityMin", toInt(e.target.value))}>
                        {QUALITIES.map((q) => <option key={q} value={q}>{t("gearfinder.search.qualityMin", { name: t(`gearfinder.quality.${q}`) })}</option>)}
                    </select>
                </label>
                <label className="gf-filter">
                    <span>{t("gearfinder.search.effect")}</span>
                    <select className="sel-sm" value={filters.effect} onChange={(e) => set("effect", e.target.value as EffectCat | "")}>
                        <option value="">{t("gearfinder.search.anyEffect")}</option>
                        {EFFECT_CATS.map((c) => <option key={c} value={c}>{t(`gearfinder.effect.${c}`)}</option>)}
                    </select>
                </label>
                <label className="gf-filter">
                    <span>{t("gearfinder.search.stat")}</span>
                    <select className="sel-sm" value={filters.stat} onChange={(e) => set("stat", e.target.value as StatKey | "")}>
                        <option value="">{t("gearfinder.search.anyStat")}</option>
                        {STAT_KEYS.map((k) => <option key={k} value={k}>{t(`gearfinder.stat.${k}`)}</option>)}
                    </select>
                </label>
                {filters.stat && (
                    <label className="gf-filter gf-filter-num">
                        <span>{t("gearfinder.search.statMin")}</span>
                        <input className="inp-sm" type="number" min={0} inputMode="numeric" value={filters.statMin || ""} onChange={(e) => set("statMin", toInt(e.target.value))} />
                    </label>
                )}
            </div>
            <div className="gf-search-bar">
                <Switch
                    checked={filters.onlyUpgrades}
                    onChange={(v) => set("onlyUpgrades", v)}
                    label={t("gearfinder.search.onlyUpgrades")}
                    tip={t("gearfinder.search.onlyUpgradesTip")}
                />
                <Switch
                    checked={filters.showClosed}
                    onChange={(v) => set("showClosed", v)}
                    label={t("gearfinder.search.showClosed")}
                    tip={t("gearfinder.search.showClosedTip")}
                />
                <Segment<View>
                    size="sm"
                    ariaLabel={t("gearfinder.search.view")}
                    value={view}
                    onChange={setView}
                    options={[
                        { value: "def", label: t("gearfinder.search.viewDef") },
                        { value: "off", label: t("gearfinder.search.viewOff") },
                    ]}
                />
                <span className="gf-count">{t("gearfinder.search.count", { count: rows.length })}</span>
                <Button variant="ghost" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>{t("gearfinder.search.reset")}</Button>
            </div>
            <DataTable
                rows={rows}
                columns={columns}
                rowKey={(r) => String(r.item.id)}
                sort={sort}
                sortValue={sortValue}
                pageSize={25}
                wrapClassName="gf-table"
                empty={<p className="gf-quiet">{t("gearfinder.search.empty")}</p>}
            />
        </div>
    );
}
