import Switch from "../../../components/ui/form/Switch";
import { DISCORD_VISUAL_KEYS, type DiscordVisualKey } from "../../../lib/settings/settingsLogic";
import { useT } from "../../../i18n";
import InheritedRow from "./InheritedRow";

type Visuals = Record<DiscordVisualKey, boolean>;

/** The pictures a set of switches draws, in one line ("Setup als Grafik, …" or "alle aus"). */
function visualsText(value: Partial<Visuals>, t: (key: string) => string): string {
    const on = DISCORD_VISUAL_KEYS.filter((key) => value[key]).map((key) => t(`settings.discordVisuals.${key}`));
    return on.length ? on.join(", ") : t("settings.discordVisuals.noneOn");
}

/**
 * Server-Einstellungen → Bot-Auftritt, "Darstellung" (a test, Oct 2026): one
 * switch per drawn picture in bot messages — the raid overview's week strip,
 * the setup as a graphic, the Discord event's cover. Off, a message is drawn in
 * its text form again at its next update.
 *
 * #961/#1169: like the language one global default plus optional own switches
 * per server. Here only the active server's own switches are edited; the
 * default is changed under Bot & Verbund › Spielversionen.
 */
export default function DiscordVisualsCard({ value, own, defaultValue, server, onChange }: {
    value: Visuals;
    own: boolean;
    defaultValue: Visuals;
    /** the active server's name; empty = no server picked */
    server: string;
    onChange: (next: { discordVisuals: Visuals; discordVisualsOwn: boolean }) => void;
}) {
    const t = useT();
    return (
        <section className="skt-block bot-visuals">
            <h2 className="skt-h2">{t("settings.appearance.visuals")}</h2>
            <InheritedRow
                what={t("settings.appearance.visuals")}
                server={server}
                own={own}
                onOwnChange={(next) => onChange({ discordVisuals: next ? value : defaultValue, discordVisualsOwn: next })}
                defaultText={visualsText(defaultValue, t)}
            >
                {DISCORD_VISUAL_KEYS.map((key) => (
                    <Switch
                        key={key}
                        checked={value[key]}
                        onChange={(checked) => onChange({ discordVisuals: { ...value, [key]: checked }, discordVisualsOwn: own })}
                        label={t(`settings.discordVisuals.${key}`)}
                        tip={t(`settings.discordVisuals.${key}Tip`)}
                    />
                ))}
            </InheritedRow>
            <p className="skt-hint">{t("settings.discordVisuals.text")}</p>
        </section>
    );
}
