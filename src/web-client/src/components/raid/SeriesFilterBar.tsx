import type { SeriesFilter } from "../../lib/raids/eventSeries";
import { NO_FILTER, isFiltered, weekdayLong } from "../../lib/raids/eventSeries";
import { RAID_CONTENTS } from "../../lib/wow/raidIcons";
import { useT } from "../../i18n";
import Segment from "../ui/form/Segment";
import { Button } from "../ui/Button";
import { SearchIcon } from "../ui/icons/icons";

// The series page's filter as one line above the list (Wowhead's list filters as the model): a search,
// the state, and — only where the series differ in it — the raid, the leader and the weekday. Filtered,
// it says how many series are left and offers to reset; categories without a match drop out then.
export default function SeriesFilterBar({ filter, onChange, options, leaderName, shown, total }: {
    filter: SeriesFilter;
    onChange: (filter: SeriesFilter) => void;
    options: { raids: string[]; leaders: string[]; days: number[] };
    leaderName: (id: string) => string;
    shown: number;
    total: number;
}) {
    const t = useT();
    const patch = (p: Partial<SeriesFilter>) => onChange({ ...filter, ...p });
    const raidName = (id: string) => (RAID_CONTENTS[id] ? RAID_CONTENTS[id].label : id);

    return (
        <div className="sr-filters" role="search" aria-label={t("series.filter.aria")}>
            <label className="sr-search">
                <SearchIcon />
                <input type="search" value={filter.q} onChange={(e) => patch({ q: e.target.value })}
                    placeholder={t("series.filter.searchShort")} aria-label={t("series.filter.search")} />
            </label>
            <Segment<SeriesFilter["state"]>
                size="sm"
                ariaLabel={t("series.filter.stateAria")}
                value={filter.state}
                onChange={(state) => patch({ state })}
                options={[
                    { value: "all", label: t("series.filter.all") },
                    { value: "active", label: t("series.filter.active"), tip: t("series.filter.activeTip") },
                    { value: "off", label: t("series.filter.off"), tip: t("series.filter.offTip") },
                    { value: "problem", label: t("series.filter.problem"), tip: t("series.filter.problemTip") },
                ]}
            />
            {(options.raids.length > 1 || filter.raid) && (
                <select className="inp-sm" value={filter.raid} onChange={(e) => patch({ raid: e.target.value })} aria-label={t("series.filter.raid")}>
                    <option value="">{t("series.filter.anyRaid")}</option>
                    {options.raids.map((id) => <option key={id} value={id}>{raidName(id)}</option>)}
                </select>
            )}
            {(options.leaders.length > 1 || filter.leader) && (
                <select className="inp-sm" value={filter.leader} onChange={(e) => patch({ leader: e.target.value })} aria-label={t("series.filter.leader")}>
                    <option value="">{t("series.filter.anyLeader")}</option>
                    {options.leaders.map((id) => <option key={id} value={id}>{leaderName(id) || id}</option>)}
                </select>
            )}
            {(options.days.length > 1 || filter.day > 0) && (
                <select className="inp-sm" value={filter.day} onChange={(e) => patch({ day: Number(e.target.value) })} aria-label={t("series.filter.day")}>
                    <option value={0}>{t("series.filter.anyDay")}</option>
                    {options.days.map((d) => <option key={d} value={d}>{weekdayLong(d)}</option>)}
                </select>
            )}
            {isFiltered(filter) && (
                <span className="sr-count">
                    {t("series.filter.count", { shown, total })}
                    <Button size="sm" variant="ghost" onClick={() => onChange(NO_FILTER)}>{t("series.filter.reset")}</Button>
                </span>
            )}
        </div>
    );
}
