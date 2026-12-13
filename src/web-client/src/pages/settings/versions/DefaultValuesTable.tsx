import Segment from "../../../components/ui/form/Segment";
import Switch from "../../../components/ui/form/Switch";
import { Button } from "../../../components/ui/Button";
import { useT } from "../../../i18n";
import type { ServerDeviation } from "../../../api";
import { DISCORD_VISUAL_KEYS, type DiscordVisualKey } from "../../../lib/settings/settingsLogic";
import { blockOf, linkCount, type VersionSettingsBlock } from "../../../lib/settings/versionLinks";
import type { GameVersionOption } from "./SettingsGameVersion";

type BotLang = "de" | "en";
type Visuals = Record<DiscordVisualKey, boolean>;

export type DefaultValuesDraft = {
    botLanguageDefault: BotLang;
    discordVisualsDefault: Visuals;
    versionSettings: Record<string, VersionSettingsBlock>;
};

/**
 * #1169, Bot & Verbund › Spielversionen › "Standardwerte": the values every
 * server uses unless it keeps its own - bot language, Discord pictures, realm
 * and links per version. The right column names the servers with an own value;
 * they do not follow a changed standard. Saved with the page's save bar.
 */
export default function DefaultValuesTable({ versions, value, deviations, onChange, onEditLinks }: {
    versions: GameVersionOption[];
    value: DefaultValuesDraft;
    /** the standard values per version (unused for the realm, which has none) */
    versionDefaults?: Record<string, VersionSettingsBlock>;
    deviations: ServerDeviation[];
    onChange: (fields: Partial<DefaultValuesDraft>) => void;
    /** opens the links card below on that version */
    onEditLinks: (versionId: string) => void;
}) {
    const t = useT();
    const langLabel = (lang: BotLang) => t(lang === "en" ? "settings.botLanguage.en" : "settings.botLanguage.de");
    const none = <span className="skt-mut">{t("settings.defaults.none")}</span>;
    const list = (items: string[]) => (items.length
        ? <div className="skt-dev">{items.map((item) => <span key={item}>{item}</span>)}</div>
        : none);
    const byVersion = (kind: "realm" | "links", versionId: string) => list(deviations
        .filter((d) => d[kind].includes(versionId))
        .map((d) => `${d.name}: ${t("settings.defaults.ownValue")}`));
    const setBlock = (versionId: string, patch: Partial<VersionSettingsBlock>) => onChange({
        versionSettings: { ...value.versionSettings, [versionId]: { ...blockOf(value.versionSettings[versionId]), ...patch } },
    });
    const realmVersions = versions.filter((v) => v.realms !== false);

    return (
        <section className="skt-block dvt">
            <h2 className="skt-h2">{t("settings.defaults.title")}</h2>
            <table className="skt-table dvt-table">
                <colgroup>
                    <col className="dvt-c1" />
                    <col className="dvt-c2" />
                    <col className="dvt-c3" />
                </colgroup>
                <thead>
                    <tr>
                        <th scope="col">{t("settings.defaults.setting")}</th>
                        <th scope="col">{t("settings.defaults.standard")}</th>
                        <th scope="col">{t("settings.defaults.deviating")}</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <th scope="row">{t("settings.defaults.botLanguage")}</th>
                        <td>
                            <Segment<BotLang>
                                ariaLabel={t("settings.defaults.botLanguage")}
                                value={value.botLanguageDefault}
                                onChange={(botLanguageDefault) => onChange({ botLanguageDefault })}
                                options={[{ value: "de", label: langLabel("de") }, { value: "en", label: langLabel("en") }]}
                            />
                        </td>
                        <td>{list(deviations.filter((d) => d.botLanguage).map((d) => `${d.name}: ${langLabel(d.botLanguage === "en" ? "en" : "de")}`))}</td>
                    </tr>
                    <tr>
                        <th scope="row">{t("settings.defaults.visuals")}</th>
                        <td>
                            <div className="dvt-switches">
                                {DISCORD_VISUAL_KEYS.map((key) => (
                                    <Switch
                                        key={key}
                                        checked={value.discordVisualsDefault[key]}
                                        onChange={(checked) => onChange({ discordVisualsDefault: { ...value.discordVisualsDefault, [key]: checked } })}
                                        label={t(`settings.discordVisuals.${key}`)}
                                        tip={t(`settings.discordVisuals.${key}Tip`)}
                                    />
                                ))}
                            </div>
                        </td>
                        <td>{list(deviations.filter((d) => d.discordVisuals).map((d) => `${d.name}: ${t("settings.defaults.ownVisuals")}`))}</td>
                    </tr>
                    {realmVersions.map((v) => (
                        <tr key={`realm-${v.id}`}>
                            <th scope="row">{t("settings.defaults.realm", { version: v.short || v.label })}</th>
                            <td>
                                <input
                                    className="dvt-input"
                                    aria-label={t("settings.defaults.realmAria", { version: v.label })}
                                    value={blockOf(value.versionSettings[v.id]).blizzardRealmSlug}
                                    placeholder="realm-slug"
                                    spellCheck={false}
                                    onChange={(e) => setBlock(v.id, { blizzardRealmSlug: e.target.value })}
                                />
                            </td>
                            <td>{byVersion("realm", v.id)}</td>
                        </tr>
                    ))}
                    {versions.map((v) => (
                        <tr key={`links-${v.id}`}>
                            <th scope="row">{t("settings.defaults.links", { version: v.short || v.label })}</th>
                            <td>
                                <Button variant="ghost" size="sm" onClick={() => onEditLinks(v.id)}>
                                    {t("settings.defaults.editLinks", { count: linkCount(value.versionSettings[v.id]) })}
                                </Button>
                            </td>
                            <td>{byVersion("links", v.id)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="skt-hint">{t("settings.defaults.hint")}</p>
        </section>
    );
}
