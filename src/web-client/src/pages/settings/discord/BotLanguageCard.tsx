import Segment from "../../../components/ui/form/Segment";
import { useT } from "../../../i18n";
import InheritedRow from "./InheritedRow";

type BotLang = "de" | "en";

/**
 * Server-Einstellungen → Bot-Auftritt, "Sprache": the language of the bot's
 * public messages (signup message, setup, overview, panels) and the default
 * for every raider; a raider's own choice (/language, the DE/EN switch) wins for
 * what only they read.
 *
 * #924/#1169: one global default plus an optional own value per server. Here
 * only the active server's own value is edited (switch "Eigener Wert für
 * <Server>"); the default is shown read-only and changed under Bot & Verbund ›
 * Spielversionen (DefaultValuesTable).
 */
export default function BotLanguageCard({ value, own, defaultValue, server, onChange }: {
    value: BotLang;
    own: boolean;
    defaultValue: BotLang;
    /** the active server's name; empty = no server picked */
    server: string;
    onChange: (next: { botLanguage: BotLang; botLanguageOwn: boolean }) => void;
}) {
    const t = useT();
    const label = (lang: BotLang) => t(lang === "en" ? "settings.botLanguage.en" : "settings.botLanguage.de");
    return (
        <section className="skt-block bot-lang">
            <h2 className="skt-h2">{t("settings.appearance.language")}</h2>
            <InheritedRow
                what={t("settings.appearance.language")}
                server={server}
                own={own}
                onOwnChange={(next) => onChange({ botLanguage: next ? value : defaultValue, botLanguageOwn: next })}
                defaultText={label(defaultValue)}
            >
                <Segment<BotLang>
                    ariaLabel={t("settings.botLanguage.aria")}
                    value={value}
                    onChange={(botLanguage) => onChange({ botLanguage, botLanguageOwn: own })}
                    options={[
                        { value: "de", label: label("de") },
                        { value: "en", label: label("en") },
                    ]}
                />
            </InheritedRow>
            <p className="skt-hint">{t("settings.botLanguage.text")}</p>
        </section>
    );
}
