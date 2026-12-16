import { useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Crosshair, Minus, MoveUpRight, Swords, Type } from "lucide-react";
import RoleGlyph from "../RoleGlyph";
import { MarkIcon } from "../MarkIcon";
import { ZONE_GLYPHS } from "../PlanBoard";
import { RAID_MARKS, ZONE_COLORS, ZONE_TYPES, abilitiesFor, abilitySizeText, abilityZoneType, iconKeyForBoss, type InsertSpec } from "../../../lib/raidplan";
import { wowIconUrl } from "../../../lib/wow/wowIcon";
import type { Catalog, CatalogAbility, RaidplanBoss, RaidplanMarkName, RaidplanMobRef, RaidplanZoneType } from "../../../api";
import { mobInsertSpec } from "../../../lib/raidplan/assign/assign";
import FigurePortrait from "../FigurePortrait";
import { useRaidplanModels } from "../useRaidplanModels";
import { useT } from "../../../i18n";

// the role placeholders of the palette (a slot of the Besetzung), drawn by RoleGlyph
const SLOT_KINDS = ["tank", "healer", "melee", "ranged", "dps", "group"] as const;

// the role group placeholders ("Melees", "Ranged" first): a whole role, never players
const ROLE_GROUP_KINDS = ["melee", "ranged", "healer", "tank", "dps"] as const;

/** What is typed as an icon name, cleaned the way the server checks it (lower case, underscores). */
function cleanIconName(raw: string): string {
    return raw.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_'-]/g, "").slice(0, 64);
}

/**
 * The element palette on the left of the board: everything one can put on it
 * besides the players. Drag an entry onto the board (Pointer Events, so a finger
 * works too), or click / press Enter to put it near the middle. What each entry
 * inserts is an InsertSpec (lib/raidplan/), the same thing the tool bar and the
 * context menu insert.
 *
 * "Encounter": this boss (a boss the encounter list has no picture for shows
 * its instance's icon), then the mobs of the section (the catalog's adds of this
 * boss, on a trash section the instance's trash, and the mobs added by hand -
 * the same list and the same object as MobsBar's crosshair), then an enemy / add
 * and a boss-position symbol; the other bosses of the plan fold away below. "Icon-Name": any spell or ability icon of the icon
 * CDN the client already uses for its WoW icons, by its name (there is no search
 * over the names; the preview shows whether the name exists).
 */
export default function Palette({ onStart, onInsert, bosses, currentBoss, tally, mobs = [], catalog = null }: {
    onStart: (e: PointerEvent<HTMLElement>, spec: InsertSpec) => void;
    onInsert: (spec: InsertSpec) => void;
    bosses: RaidplanBoss[];
    currentBoss: string;
    /** the mobs of the section (sectionMobs): the boss entries (`b:`) among them are left out, the boss stands first on its own */
    mobs?: RaidplanMobRef[];
    /** the catalog: a mob's NPC id (npc) names its model and portrait */
    catalog?: Catalog | null;
    /** per role kind: how many of the Besetzung's slots are on the map — a kind with all of them placed is greyed out */
    tally: { kind: string; placed: number; total: number }[];
}) {
    const t = useT();
    const [name, setName] = useState("");
    const [found, setFound] = useState(false);
    const clean = cleanIconName(name);
    const entry = (key: string, spec: InsertSpec, label: string, body: ReactNode, disabled = false) => (
        <button
            key={key} type="button" className={`rp-pal-item${disabled ? " is-full" : ""}`} data-tip={label} aria-label={label} aria-disabled={disabled}
            onPointerDown={(e) => { if (!disabled) onStart(e, spec); }}
            onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onInsert(spec); } }}
        >
            {body}
        </button>
    );
    /** A role slot of the palette: it places one of the Besetzung's slots; once all are on the map it is greyed out and says so. */
    const slotEntry = (kind: string) => {
        const tl = tally.find((x) => x.kind === kind);
        const off = !!tl && tl.placed >= tl.total;
        const name = t(`raidBoard.slot.kind.${kind}`);
        const label = tl ? `${name} ${tl.placed}/${tl.total}${off ? ` · ${t("raidBoard.palette.allPlaced")}` : ""}` : name;
        return entry(kind, { type: "slot", kind: kind as never, label: "" }, label, (
            <>
                <RoleGlyph role={kind} size={30} />
                {tl && <span className="rp-pal-tally">{tl.placed}/{tl.total}</span>}
            </>
        ), off);
    };
    const models = useRaidplanModels();
    const real = bosses.filter((b) => !b.trash && !b.general);
    const bossEntry = (b: RaidplanBoss) => entry(`boss-${b.key}`, { type: "icon", iconKey: iconKeyForBoss(b.iconUrl), label: b.name, mobId: `b:${b.key}` }, b.name, <img className="rp-pal-boss" src={b.iconUrl} alt="" width={28} height={28} draggable={false} />);
    const own = real.filter((b) => b.key === currentBoss);
    const others = real.filter((b) => b.key !== currentBoss);
    const mobEntry = (m: RaidplanMobRef) => {
        // a mob with an NPC id goes on the map as mob:<npc> (mobObjectKey) and shows the same face here: portrait, model crop or the fallback
        const spec = mobInsertSpec(m, catalog);
        // a spell icon of the catalog, else the enemy symbol, when neither a portrait nor a model is there
        const fallback = m.icon && m.icon.indexOf(":") < 0 ? <img className="rp-pal-boss" src={wowIconUrl(m.icon, 56)} alt="" width={28} height={28} draggable={false} /> : <Swords size={22} />;
        return entry(`mob-${m.id}`, spec, m.name, <FigurePortrait iconKey={spec.iconKey} models={models} size={28} className="rp-pal-boss" fallback={fallback} />);
    };
    // the boss's abilities in their true size (docs/raidplan/abilities.md), then the tools every boss of the version has (Frost Trap)
    const abilities = abilitiesFor(catalog?.abilities, currentBoss);
    const abilityEntry = (a: CatalogAbility) => {
        const size = abilitySizeText(a);
        const tip = size ? t("raidBoard.ability.tip", { name: a.name, size }) : t("raidBoard.ability.tipIcon", { name: a.name });
        const swatch = { "--rp-sw": ZONE_COLORS[abilityZoneType(a)] } as CSSProperties;
        return entry(`ab-${a.id}`, { type: "ability", ability: a }, tip, (
            <span className={`rp-pal-ab${size ? "" : " is-icon"}`} style={swatch}>
                <img className="rp-pal-boss" src={wowIconUrl(a.icon, 56)} alt="" width={28} height={28} draggable={false} />
            </span>
        ));
    };
    return (
        <aside className="rp-palette" aria-label={t("raidBoard.palette.title")}>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.marks")}</h3>
                <div className="rp-pal-grid rp-pal-marks">
                    {RAID_MARKS.map((m) => entry(m, { type: "mark", mark: m }, t(`raidBoard.mark.${m}`), <MarkIcon mark={m as RaidplanMarkName} size={22} />))}
                </div>
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.slots")}</h3>
                <div className="rp-pal-grid">
                    {SLOT_KINDS.map((kind) => slotEntry(kind))}
                    {entry("label", { type: "slot", kind: "label", label: t("raidBoard.slot.kind.label") }, t("raidBoard.slot.kind.label"), <span className="rp-pal-text">Abc</span>)}
                </div>
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.encounter")}</h3>
                <div className="rp-pal-grid">
                    {own.map(bossEntry)}
                    {mobs.filter((m) => m.id.indexOf("b:") !== 0).map(mobEntry)}
                    {entry("enemy", { type: "icon", iconKey: "enemy", label: "" }, t("raidBoard.icon.enemy"), <Swords size={22} />)}
                    {entry("bosspos", { type: "icon", iconKey: "bosspos", label: "" }, t("raidBoard.icon.bosspos"), <Crosshair size={22} />)}
                </div>
                {abilities.boss.length + abilities.tools.length > 0 && (
                    <>
                        <h4 className="rp-kicker rp-pal-sub">{t("raidBoard.ability.abilities")}</h4>
                        {abilities.boss.length > 0
                            ? <div className="rp-pal-grid">{abilities.boss.map(abilityEntry)}</div>
                            : <p className="rp-muted rp-pal-hint">{t("raidBoard.ability.none")}</p>}
                        {abilities.tools.length > 0 && (
                            <>
                                <h4 className="rp-kicker rp-pal-sub">{t("raidBoard.ability.tools")}</h4>
                                <div className="rp-pal-grid">{abilities.tools.map(abilityEntry)}</div>
                            </>
                        )}
                    </>
                )}
                {others.length > 0 && (
                    <details className="rp-pal-more">
                        <summary className="rp-muted">{t("raidBoard.palette.otherBosses", { count: others.length })}</summary>
                        <div className="rp-pal-grid">{others.map(bossEntry)}</div>
                    </details>
                )}
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.iconByName")}</h3>
                <div className="rp-pal-name">
                    <input
                        value={name} placeholder="spell_fire_fireball" aria-label={t("raidBoard.palette.iconByName")}
                        onChange={(e) => { setName(e.target.value); setFound(false); }}
                        onKeyDown={(e) => { if (e.key === "Enter" && found) { onInsert({ type: "icon", iconKey: `wow:${clean}`, label: "" }); } }}
                    />
                    {clean.length >= 2 && (
                        <button
                            type="button" className="rp-pal-item rp-pal-preview" disabled={!found} aria-label={t("raidBoard.palette.iconInsert")} data-tip={found ? t("raidBoard.palette.iconInsert") : t("raidBoard.palette.iconUnknown")}
                            onPointerDown={(e) => found && onStart(e, { type: "icon", iconKey: `wow:${clean}`, label: "" })}
                            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && found) { e.preventDefault(); onInsert({ type: "icon", iconKey: `wow:${clean}`, label: "" }); } }}
                        >
                            <img key={clean} src={wowIconUrl(clean, 56)} alt="" width={28} height={28} draggable={false} onLoad={() => setFound(true)} onError={() => setFound(false)} />
                        </button>
                    )}
                </div>
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.zones")}</h3>
                <div className="rp-pal-grid">
                    {ZONE_TYPES.map((z) => entry(z, { type: "zone", zoneType: z, shape: "rect" }, t(`raidBoard.zone.${z}`), (
                        <span className="rp-pal-swatch" style={{ "--rp-sw": ZONE_COLORS[z as RaidplanZoneType] } as CSSProperties} aria-hidden="true">{ZONE_GLYPHS[z]}</span>
                    )))}
                    {entry("ellipse", { type: "zone", zoneType: "neutral", shape: "ellipse" }, t("raidBoard.zone.ellipse"), <span className="rp-pal-swatch rp-pal-round" style={{ "--rp-sw": ZONE_COLORS.neutral } as CSSProperties} aria-hidden="true" />)}
                </div>
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker" data-tip={t("raidBoard.roleGroupUi.hint")}>{t("raidBoard.palette.roleGroups")}</h3>
                <div className="rp-pal-grid">
                    {ROLE_GROUP_KINDS.map((role) => entry(`role-${role}`, { type: "zone", zoneType: "role", shape: "ellipse", role }, t(`raidBoard.roleGroup.${role}`), <RoleGlyph role={role} size={30} />))}
                </div>
            </div>
            <div className="rp-palette-group">
                <h3 className="rp-kicker">{t("raidBoard.palette.shapes")}</h3>
                <div className="rp-pal-grid">
                    {entry("arrow", { type: "line", kind: "arrow" }, t("raidBoard.line.arrow"), <MoveUpRight size={22} />)}
                    {entry("line", { type: "line", kind: "line" }, t("raidBoard.line.line"), <Minus size={22} />)}
                    {entry("text", { type: "text", text: t("raidBoard.text.default") }, t("raidBoard.tool.text"), <Type size={22} />)}
                </div>

            </div>
            <p className="rp-muted rp-pal-hint">{t("raidBoard.palette.hint")}</p>
        </aside>
    );
}
