import { useT } from "../../../i18n";
import type { RaidGroupRaid } from "../../../api";
import type { MenuItem } from "../../../lib/raidplan";
import ContextMenu from "../../../components/raidplan/editor/inspector/ContextMenu";

/** Where the raider of the menu stands in the raid shown. */
export type SlotPlace = "group" | "bench" | "pool";

/**
 * The right-click menu on a raider (groups, bench, "Angemeldet"): one entry per raid
 * of the group ("Raid 2: Onyxias Hort 2"), or "Einteilen" outside a group, then the
 * bench, back into "Angemeldet" and "Anmeldung bearbeiten". A raid that is full,
 * cancelled or already holds them stands there greyed out, so the list never changes
 * its order. The raid shown takes them onto `canPlace`, its free place.
 */
export function SlotMenu({ x, y, name, raids, current, place, canPlace, onRaid, onBench, onPool, onEdit, onClose }: {
    x: number;
    y: number;
    /** the character of the line that was clicked */
    name: string;
    /** the raids of the group; empty outside one */
    raids: RaidGroupRaid[];
    /** the raid shown */
    current: string;
    place: SlotPlace;
    /** the raid shown has a free place in a group */
    canPlace: boolean;
    onRaid: (id: string) => void;
    onBench: () => void;
    onPool: () => void;
    onEdit: () => void;
    onClose: () => void;
}) {
    const t = useT();
    const hereOff = place === "group" || !canPlace;
    const entry = (id: string, section: string, disabled = false): MenuItem => ({ id, section, disabled, danger: false });
    const items: MenuItem[] = [
        ...(raids.length
            ? raids.map((r) => entry(`raid:${r.id}`, "raid", r.id === current ? hereOff : !!r.cancelled || r.placed >= r.size))
            : [entry(`raid:${current}`, "raid", hereOff)]),
        ...(place === "bench" ? [] : [entry("bench", "place")]),
        ...(place === "pool" ? [] : [entry("pool", "place")]),
        entry("edit", "edit"),
    ];
    const label = (i: MenuItem) => {
        if (!i.id.startsWith("raid:")) return t(`setup.slotMenu.${i.id}`);
        const raid = raids.find((r) => `raid:${r.id}` === i.id);
        return raid ? t("setup.slotMenu.raid", { index: raid.index, title: raid.title }) : t("setup.slotMenu.place");
    };
    const pick = (id: string) => {
        if (id === "bench") onBench();
        else if (id === "pool") onPool();
        else if (id === "edit") onEdit();
        else onRaid(id.slice("raid:".length));
    };
    return <ContextMenu x={x} y={y} title={name} items={items} labelFor={label} onPick={pick} onClose={onClose} />;
}
