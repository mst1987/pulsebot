// Which servers are PuG servers (the switch "PuG-Server", `pug: true` in
// discordServers.servers, docs/pug-server.md). Kept apart from pugOnboarding.js
// (Discord, roles, roster): readers such as the "Newest raids" message
// (services/talk/newestRaids.js) only need the answer, not the onboarding.
const { getConfig } = require("../../../stores/settings/configStore");

const str = (v) => String(v === undefined || v === null ? "" : v).trim();

/** The servers with the switch "PuG-Server" (`pug: true` in discordServers.servers), in list order. */
function pugServerIds(config = getConfig()) {
    const servers = (config && config.discordServers && config.discordServers.servers) || [];
    return servers.filter((s) => s && s.pug === true).map((s) => str(s.guildId)).filter(Boolean);
}

/** Whether a server has the switch "PuG-Server": only those get roles & onboarding. */
function isPugServer(guildId, config = getConfig()) {
    return pugServerIds(config).includes(str(guildId));
}

module.exports = { pugServerIds, isPugServer };
