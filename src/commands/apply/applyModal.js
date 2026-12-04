const { MessageFlags, ChannelType, ThreadAutoArchiveDuration } = require("discord.js");
const { card } = require("../../utils/discord/card");
const { pendingApplications } = require("../../utils/recruitment/applicationState");
// The armory/WCL templates of the application's game version (#542/#553, Einstellungen → Spielversion).
const { versionLinks, versionLabel } = require("../../services/versions/versionSettings");
const { LEGACY_VERSION } = require("../../config/gameVersions");
const { VERSION_FIELD, versionFieldValue } = require("../../utils/recruitment/applyVersion");
// The application channel + officer role of the server /apply ran on (#924, per server).
const serverDefaults = require("../../services/discord/servers/serverDefaults");
const { getClass } = require("../../config/data/applyClasses");
const WarcraftLogs = require("../../classes/warcraftlogs");
const { analyzeApplicant, applicantSource } = require("../../utils/logcheck/applicant");

function buildApplicantEmbeds(characterName, analysis) {
    const embeds = [];

    // 1) parse overview (best percentile per boss, current content)
    const ov = analysis.overview
        .map((p) => `\`${String(Math.round(p.percentile)).padStart(3)}%\` ${p.encounterName} — ${p.spec} (${Math.round(p.total)} dps)`)
        .join("\n");
    embeds.push({
        title: `📊 Parse-Übersicht — ${characterName}`,
        description: ov || "Keine Parses gefunden.",
        color: 0x3498db,
    });

    // 2) CLA analysis of the last raid
    const last = analysis.last;
    // the report on the log site of the application's version (#553)
    const reportUrl = analysis.reportUrl || undefined;
    const date = new Date(last.startTime).toLocaleDateString("de-DE");
    const rel = new Set(analysis.relevant || []);
    const pots = analysis.potions || { destruction: 0, haste: 0, mana: 0 };
    // a version with potions of its own names its groups; none of them is tied to a spec
    const groups = analysis.potionGroups;
    const potLine = (groups ? groups.map((g) => [g.label, g.key]) : [["Destruction", "destruction"], ["Haste", "haste"], ["Mana", "mana"]])
        .map(([label, key]) => (rel.has(key) ? `**${label}: ${pots[key] || 0}** ✅` : `${label}: ${pots[key] || 0}`))
        .join(" · ");
    const c = analysis.consumables;
    const weapon = !c || c.weaponOiled === null ? "" : ` · Waffe ${groups
        ? (c.weaponOiled ? "verbessert ✅" : "ohne Verbesserung ⚠️")
        : (c.weaponOiled ? "geölt ✅" : "nicht geölt ⚠️")}`;
    const consLine = c
        ? `Flask ${c.flask}% · Elixiere ${c.elixir}% · Food ${c.food}%${weapon}`
        : "keine Daten";
    const gi = analysis.gearIssues || [];
    const giLine = gi.length
        ? gi.map((i) => `• ${i.itemName} [${i.label}]`).join("\n").slice(0, 1000)
        : "✅ keine Gear-Probleme";

    embeds.push({
        title: `🔍 Log-Check — letzter Raid (${date})`,
        url: reportUrl,
        color: gi.length ? 0xe0a23a : 0x2ecc71,
        fields: [
            { name: groups ? "⚗️ Potions" : "⚗️ Potions (✅ = passend für Spec)", value: potLine, inline: false },
            { name: "🧪 Consumables", value: consLine, inline: false },
            { name: "🛡️ Gear / Enchants", value: giLine, inline: false },
        ],
        footer: { text: `Report: ${last.reportID}` },
    });

    return embeds;
}

// Discord rejects the whole message when a single embed field value exceeds 1024
// characters — the modal allows up to 1500, so cut before the API does.
const FIELD_LIMIT = 1024;
function truncate(value, limit = FIELD_LIMIT) {
    const text = String(value ?? "");
    return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function getEmojiString(guildEmojis, iconName) {
    if (!guildEmojis || !iconName) return "";
    const emoji = guildEmojis.find((e) => e.name.toLowerCase() === iconName.toLowerCase());
    return emoji ? `<:${emoji.name}:${emoji.id}> ` : "";
}

/**
 * Logs-Analyse des Bewerbers (Parse-Übersicht + CLA des letzten Raids) — best
 * effort, on the realm and log site of the application's version (#553). A
 * version without that lookup says so instead of asking another realm.
 */
async function postApplicantAnalysis(thread, characterName, pending, versionId, guildId = "") {
    try {
        if (!applicantSource(versionId, { guildId }).ready) {
            await thread.send(card({
                kind: "warn",
                title: "Keine Log-Analyse",
                text: `Für **${versionLabel(versionId)}** fehlen Realm, Region oder Warcraft-Logs-Link (Einstellungen → Spielversion).`,
            }));
            return;
        }
        const wcl = new WarcraftLogs();
        const analysis = await analyzeApplicant(wcl, characterName, {
            className: pending.className,
            spec: pending.spec,
        }, { versionId, guildId });
        if (analysis) {
            const embeds = buildApplicantEmbeds(characterName, analysis);
            for (const e of embeds) await thread.send({ embeds: [e] });
        } else {
            await thread.send(card({ kind: "warn", title: "Keine Parses", text: `Keine Warcraft-Logs-Parses für **${characterName}** gefunden.` }));
        }
    } catch (analysisError) {
        console.error("applicant analysis failed:", analysisError.message);
    }
}

module.exports = {
    name: "apply-modal",
    description: "Bewerbungs-Modal Submit",
    // A component of /apply: it needs the same access (services/discord/botAccess.js).
    accessOf: "apply",
    async execute(interaction, client) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const characterName = interaction.fields.getTextInputValue("characterName");
        let armoryLink = interaction.fields.getTextInputValue("armoryLink") || "";
        let logsLink = interaction.fields.getTextInputValue("logsLink") || "";
        const description = interaction.fields.getTextInputValue("description") || "";

        const pending = pendingApplications.get(interaction.user.id) || {};
        pendingApplications.delete(interaction.user.id);
        // The game version the apply button named (#553); a flow whose state was
        // lost (restart, 30-minute sweep) counts as one from before: TBC.
        const versionId = pending.versionId || LEGACY_VERSION;

        // auto-fill missing links from the version's templates ({char} placeholder);
        // a version without a template leaves the link out
        // The server's own armory/log templates win (#923).
        const links = versionLinks(versionId, { guildId: interaction.guildId });
        let armoryAuto = false;
        let logsAuto = false;
        if (!armoryLink && links.armory(characterName)) { armoryLink = links.armory(characterName); armoryAuto = true; }
        if (!logsLink && links.wcl(characterName)) { logsLink = links.wcl(characterName); logsAuto = true; }

        const guildEmojis = interaction.guild?.emojis.cache;
        const cls = getClass(pending.class);
        const classSpec = pending.className
            ? `${getEmojiString(guildEmojis, cls ? cls.icon : "")}${pending.className}${pending.spec ? ` – ${pending.spec}` : ""}`
            : "Unbekannt";
        const threadTitle = pending.spec ? `${pending.spec} - ${characterName}` : characterName;

        const guildId = interaction.guildId || (interaction.guild && interaction.guild.id) || "";
        const applicationChannelId = serverDefaults.applicationChannelId(guildId);
        const officerRoleId = serverDefaults.officerRoleId(guildId);
        // this server has no application channel: nothing is posted, the applicant is told so
        const noChannel = () => interaction.editReply(card({
            kind: "error",
            title: "Bewerbung nicht möglich",
            text: "Auf diesem Server ist kein Bewerbungs-Kanal eingerichtet. Bitte wende dich an einen Officer.",
        }));
        if (!applicationChannelId) {
            await noChannel();
            return;
        }

        let thread = null;
        try {
            const channel = await client.channels.fetch(applicationChannelId);
            // the bot sees channels of every server: one of another server counts as none here (#924)
            if (!channel || String(channel.guildId || "") !== String(guildId)) {
                await noChannel();
                return;
            }
            thread = await channel.threads.create({
                name: threadTitle,
                autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
                type: ChannelType.PublicThread,
            });

            const auto = " (automatisch ermittelt)";
            const fields = [
                { name: "Bewerber", value: `<@${interaction.user.id}>`, inline: true },
                { name: "Charakter", value: characterName, inline: true },
                { name: "Klasse / Spec", value: classSpec, inline: true },
                // read back by the Bewerbungen tab (discord.parseApplicationEmbed)
                { name: VERSION_FIELD, value: versionFieldValue(links.versionId), inline: true },
            ];
            if (armoryLink) fields.push({ name: `Armory${armoryAuto ? auto : ""}`, value: truncate(armoryLink), inline: false });
            if (logsLink) fields.push({ name: `WarcraftLogs${logsAuto ? auto : ""}`, value: truncate(logsLink), inline: false });
            // a long text goes into its own message instead of being cut off in the embed
            const descriptionTooLong = description.length > FIELD_LIMIT;
            if (description && !descriptionTooLong) {
                fields.push({ name: "Über den Bewerber", value: description, inline: false });
            }

            const embed = {
                title: `Neue Bewerbung von ${interaction.member?.displayName || interaction.user.username}`,
                color: 0x9b59b6,
                fields,
                footer: {
                    text: `Discord: ${interaction.user.username} | ${new Date().toLocaleDateString("de-DE")}`,
                },
            };

            const officerPing = officerRoleId ? `<@&${officerRoleId}> ` : "";
            const mentions = { users: [interaction.user.id], roles: officerRoleId ? [officerRoleId] : [] };
            const notice = `${officerPing}Neue Bewerbung von <@${interaction.user.id}>!`;
            let embedPosted = true;
            try {
                await thread.send({ content: notice, embeds: [embed], allowedMentions: mentions });
            } catch (sendError) {
                embedPosted = false;
                // never leave an empty thread behind: retry without the embed, so at least
                // the raw application survives a rejected embed
                console.error("application embed rejected:", sendError.code || "", sendError.message);
                await thread.send(card({
                    kind: "raid",
                    color: 0x9b59b6,
                    mentions: notice,
                    facts: [["Charakter", characterName], ["Klasse / Spec", classSpec]],
                    text: [armoryLink ? `**Armory:** ${armoryLink}` : "", logsLink ? `**WarcraftLogs:** ${logsLink}` : ""].filter(Boolean).join("\n"),
                    allowedMentions: mentions,
                }));
            }

            if (description && (descriptionTooLong || !embedPosted)) {
                await thread.send(card({ title: "Über den Bewerber", text: truncate(description, 2000) }));
            }

            await interaction.editReply(card({ kind: "ok", title: "Bewerbung eingereicht", text: "Deine Bewerbung wurde eingereicht! Wir melden uns bei dir." }));

            await postApplicantAnalysis(thread, characterName, pending, links.versionId, interaction.guildId);
        } catch (error) {
            console.error("Error creating application thread:", error.code || "", error.message, error);
            // an empty thread tells the officers nothing — drop it if we could not fill it
            if (thread) {
                try {
                    await thread.delete("Bewerbung konnte nicht gepostet werden");
                } catch (cleanupError) {
                    console.error("could not remove the empty application thread:", cleanupError.message);
                }
            }
            await interaction.editReply(card({
                kind: "error",
                title: "Bewerbung fehlgeschlagen",
                text: "Fehler beim Einreichen der Bewerbung. Bitte versuche es erneut oder kontaktiere einen Officer.",
            }));
        }
    },
};
