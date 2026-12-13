import type { ReactNode } from "react";
import { Button } from "../../../components/ui/Button";
import Switch from "../../../components/ui/form/Switch";
import AllSettingsLink from "../../../components/settings/AllSettingsLink";
import { useT } from "../../../i18n";

/**
 * #1169 Bot-Auftritt: one value the server either takes from the default of all
 * servers or keeps on its own. The switch on the right is "Eigener Wert für
 * <Server>"; on, the value is edited here (with the default beside it and
 * "Auf Standard zurücksetzen"); off, the row says which default it follows and
 * where that default is changed (Bot & Verbund › Spielversionen). The default
 * itself is never edited on this page. Without an active server there is no own
 * value: the row only shows the default.
 */
export default function InheritedRow({ what, server, own, onOwnChange, defaultText, children }: {
    /** the setting's name, for the switch's label ("Sprache") */
    what: string;
    /** the active server's name; empty = no server picked */
    server: string;
    own: boolean;
    onOwnChange: (own: boolean) => void;
    /** the default of all servers in words ("Deutsch", "Setup als Grafik") */
    defaultText: string;
    /** the editor of the own value */
    children: ReactNode;
}) {
    const t = useT();
    const synced = (
        <p className="skt-inh">
            {t("settings.appearance.synced")} <b>{defaultText}</b>.{" "}
            {t("settings.appearance.changeAt")}{" "}
            <AllSettingsLink section="spielversionen" inline>{t("settings.appearance.changeLink")}</AllSettingsLink>.
        </p>
    );
    if (!server) {
        return (
            <div className="skt-set">
                <div className="skt-set-txt">
                    <p className="skt-set-ttl">{t("settings.appearance.noServerTitle")}</p>
                    {synced}
                </div>
            </div>
        );
    }
    return (
        <div className="skt-set">
            <div className="skt-set-txt">
                <p className="skt-set-ttl">{t("settings.appearance.ownTitle", { server })}</p>
                {own ? (
                    <div className="skt-set-val">
                        {children}
                        <span className="skt-mut">{t("settings.appearance.defaultAll", { value: defaultText })}</span>
                        <Button variant="ghost" size="sm" onClick={() => onOwnChange(false)}>{t("settings.appearance.reset")}</Button>
                    </div>
                ) : synced}
            </div>
            <Switch
                className="skt-set-sw"
                checked={own}
                onChange={onOwnChange}
                label={<span className="vf-sr">{t("settings.appearance.ownAria", { server, what })}</span>}
                tip={t("settings.appearance.ownTip")}
                tipHead={t("settings.appearance.ownTitle", { server })}
            />
        </div>
    );
}
