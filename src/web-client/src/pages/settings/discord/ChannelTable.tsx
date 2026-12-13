import type { ReactNode } from "react";
import type { Role, TextChannel } from "../../../api";
import { ChannelPicker, RolePicker } from "../../../components/settings/settingsUi";
import { FieldLabel } from "../../../components/ui/form/Field";
import { Button } from "../../../components/ui/Button";
import { tParts, useT } from "../../../i18n";
import { LogChannelsField } from "../SettingsFields";
import type { Draft } from "../settingsDraft";

type ChannelFields = Pick<Draft, "raidChannelId" | "applicationChannelId" | "officerRoleId" | "logChannels" | "signupNoteChannelId" | "guildBankChannelId">;

/**
 * Server-Einstellungen › Kanäle (#1169, canvas A1): every channel and role the
 * bot uses on the active server as one table "Wofür → Kanal oder Rolle". The
 * two signup channels stay full admins only (as under Bot & Verbund before):
 * anyone else reads the channel name. A category's own channels stay with the
 * category; the Twitch channel is picked per streamer under Bot-Auftritt.
 */
export default function ChannelTable({ value, channels, roles, versions, server, canEditSignup, onChange, onOpenTwitch }: {
    value: ChannelFields;
    channels: TextChannel[];
    roles: Role[];
    versions: { id: string; label: string }[];
    /** The active server's name; "" = none is active (no log channels then). */
    server: string;
    /** Full admins write the "Vielleicht" / "Absagen" and guild bank channels. */
    canEditSignup: boolean;
    onChange: (fields: Partial<ChannelFields>) => void;
    onOpenTwitch: () => void;
}) {
    const t = useT();
    const channelName = (id: string) => {
        if (!id) return t("settings.discordServers.channelUnset");
        const hit = channels.find((c) => c.id === id);
        return hit ? `#${hit.name}` : tParts("settings.ui.unknown", { id });
    };
    const row = (key: string, label: string, tip: string, tipSub: string, control: ReactNode, htmlFor?: string) => (
        <tr key={key} data-row={key}>
            <th scope="row"><FieldLabel htmlFor={htmlFor} tip={tip} tipSub={tipSub}>{label}</FieldLabel></th>
            <td className="set-field">{control}</td>
        </tr>
    );
    const readOnly = (id: string) => <span className="skt-read" data-tip={t("settings.channelTable.adminOnlyRead")}>{channelName(id)}</span>;

    return (
        <div className="skt">
            <p className="muted skt-sub">{server ? t("settings.channelTable.sub", { server }) : t("settings.channelTable.subNoServer")}</p>
            <div className="table-scroll">
                <table className="skt-table">
                    <thead>
                        <tr><th scope="col">{t("settings.channelTable.what")}</th><th scope="col">{t("settings.channelTable.where")}</th></tr>
                    </thead>
                    <tbody>
                        {row("raid", t("settings.channelTable.raid"), t("settings.page.raidChannel"), t("settings.page.raidChannelSub"),
                            <ChannelPicker id="set-raid-channel" value={value.raidChannelId} channels={channels} onChange={(raidChannelId) => onChange({ raidChannelId })} />, "set-raid-channel")}
                        {row("applications", t("settings.channelTable.applications"), t("settings.page.appChannel"), t("settings.page.appChannelSub"),
                            <ChannelPicker id="set-app-channel" value={value.applicationChannelId} channels={channels} onChange={(applicationChannelId) => onChange({ applicationChannelId })} />, "set-app-channel")}
                        {row("officer", t("settings.channelTable.officer"), t("settings.page.officerRole"), t("settings.page.officerRoleSub"),
                            <RolePicker id="set-officer" value={value.officerRoleId} roles={roles} onChange={(officerRoleId) => onChange({ officerRoleId })} placeholder={t("settings.page.noPing")} />, "set-officer")}
                        {row("logs", t("settings.channelTable.logs"), t("settings.page.logChannels"), t("settings.page.logChannelsSub"),
                            server ? (
                                <LogChannelsField entries={value.logChannels} channels={channels} versions={versions} onChange={(logChannels) => onChange({ logChannels })} />
                            ) : <p className="muted">{t("settings.fields.logNoServer")}</p>)}
                        {server && row("note", t("settings.channelTable.note"), t("settings.discordServers.noteTip"), t("settings.discordServers.noteTipSub"),
                            canEditSignup
                                ? <ChannelPicker id="set-note-channel" value={value.signupNoteChannelId} channels={channels} placeholder={t("settings.discordServers.noPost")} onChange={(signupNoteChannelId) => onChange({ signupNoteChannelId })} />
                                : readOnly(value.signupNoteChannelId),
                            canEditSignup ? "set-note-channel" : undefined)}
                        {server && row("bank", t("settings.channelTable.bank"), t("settings.discordServers.bankTip"), t("settings.discordServers.bankTipSub"),
                            canEditSignup
                                ? <ChannelPicker id="set-bank-channel" value={value.guildBankChannelId} channels={channels} placeholder={t("settings.discordServers.noBank")} onChange={(guildBankChannelId) => onChange({ guildBankChannelId })} />
                                : readOnly(value.guildBankChannelId),
                            canEditSignup ? "set-bank-channel" : undefined)}
                        {row("twitch", t("settings.channelTable.twitch"), t("settings.channelTable.twitch"), t("settings.channelTable.twitchHint"),
                            <span className="skt-twitch">
                                <span className="muted">{t("settings.channelTable.twitchHint")}</span>
                                <Button variant="ghost" size="sm" onClick={onOpenTwitch}>{t("settings.channelTable.twitchLink")}</Button>
                            </span>)}
                    </tbody>
                </table>
            </div>
            <p className="muted skt-foot">{t("settings.channelTable.foot")}</p>
        </div>
    );
}
