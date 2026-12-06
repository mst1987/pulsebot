// A gear check as GET /api/profile/gearcheck answers it (apiRoutes/roster/gearCheck.js): a combat rogue
// on WoW Forever, signed up for Onyxia, with one missing and one weak enchant - the names and the raid
// preparation as services/characters/raidPrep.js reads them from foreverRaidPrep.json.
import type { GearCheck, GearCheckEnchant, PrepGroup, PrepItem } from "../../api";

const item = (id: number, kind: string, de: string, en: string, icon = `inv_potion_${id % 100}`): PrepItem => ({ id, kind, de, en, icon });
const ench = (id: number, label: string, labelEn = label, icon = "inv_misc_gem_02") => ({ id, label, labelEn, icon });

export const ROGUE_GROUPS: PrepGroup[] = [
    {
        kind: "flask",
        best: [item(274273, "flask", "Fläschchen der natürlichen Genauigkeit", "Flask of Natural Accuracy")],
        ok: [item(274274, "flask", "Fläschchen der natürlichen Aggression", "Flask of Natural Aggression")],
        hint: { de: "Fläschchen halten 2 Stunden und bleiben über den Tod hinaus.", en: "Flasks last 2 hours and stay through death." },
    },
    {
        kind: "food",
        best: [item(13928, "food", "Gegrillter Kalmar", "Grilled Squid")],
        ok: [],
        hint: null,
    },
    {
        kind: "elixirs",
        best: [item(13452, "elixir", "Elixier des Mungos", "Elixir of the Mongoose")],
        ok: [
            item(9187, "elixir", "Elixier der großen Beweglichkeit", "Elixir of Greater Agility"),
            item(9206, "elixir", "Elixier der großen Stärke", "Elixir of Greater Strength"),
            item(12451, "elixir", "Kraft des Juju", "Juju Power"),
            item(12460, "elixir", "Macht des Juju", "Juju Might"),
            item(12820, "elixir", "Feuerwasser der Winterfelle", "Winterfall Firewater"),
        ],
        hint: null,
    },
];

export const ROGUE_ENCHANTS: GearCheckEnchant[] = [
    { slot: "HEAD", status: "best", worn: ench(2585, "Arkanum des Eifers", "Arcanum of Focus"), better: [] },
    { slot: "CHEST", status: "weak", worn: ench(1891, "+4 Werte", "+4 Stats"), better: [ench(1892, "Große Werte", "Greater Stats")] },
    { slot: "BACK", status: "ok", worn: ench(849, "Geringe Beweglichkeit", "Lesser Agility"), better: [] },
    { slot: "HANDS", status: "missing", worn: null, better: [ench(2564, "Große Beweglichkeit", "Greater Agility"), ench(927, "Beweglichkeit", "Agility", "")] },
    { slot: "LEGS", status: "missing", extra: true, worn: null, better: [ench(2586, "Arkanum der Raserei", "Arcanum of Rapidity")] },
];

export function rogueCheck(over: Partial<GearCheck> = {}): GearCheck {
    return {
        character: {
            key: "kalto|thunderstrike", name: "Kalto Brennwald", realm: "Thunderstrike", className: "Rogue", versionId: "forever",
            specs: [
                { key: "Rogue-Combat", label: "Kampf", labelEn: "Combat" },
                { key: "Rogue-Assassination", label: "Meucheln", labelEn: "Assassination" },
            ],
        },
        versionId: "forever",
        spec: "Rogue-Combat",
        nextRaid: { id: "ev1", title: "Onyxia Donnerstag", startTime: 1765400000, instanceId: "forever-ony", instanceName: "Onyxia" },
        supported: true,
        sheet: { state: "found", armoryUrl: "https://armory.example/kalto", summary: { itemLevel: 61 } },
        gear: [
            { slot: "CHEST", item: { name: "Weste der Wildherzen", id: 16721, quality: "epic", icon: "https://icons.example/chest.jpg" }, enchant: "+4 Werte" },
            { slot: "HANDS", item: { name: "Nachtschleicherhandschuhe", id: 16826, quality: "rare", icon: "https://icons.example/hands.jpg" }, enchant: "" },
        ],
        enchants: { items: ROGUE_ENCHANTS, missing: 2, weak: 1, good: 2 },
        prep: {
            spec: "Rogue-Combat",
            hasSpecList: true,
            groups: ROGUE_GROUPS,
            raid: {
                instanceId: "forever-ony",
                name: { de: "Onyxia", en: "Onyxia" },
                items: [{
                    ...item(13457, "potion", "Großer Feuerschutztrank", "Greater Fire Protection Potion"),
                    why: { de: "Fängt Feuerschaden ab, wirkt 2 Minuten.", en: "Absorbs fire damage for 2 minutes." },
                }],
                note: { de: "Die natürlichen Fläschchen geben hier nur +30 Ausdauer.", en: "The natural flasks only give +30 stamina here." },
            },
        },
        source: { checkedAt: 1765000000000, guides: "method.gg/Wowhead", asOf: "2026-12-06" },
        ...over,
    };
}
