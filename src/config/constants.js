// Fixed facts and tuning values of the bot: ids that belong to someone else
// (the Raid-Helper bot user), colours, timeouts. Unlike config/defaults.js
// nothing here is meant to be changed in the admin menu, and unlike
// config/env.js nothing here depends on the machine the bot runs on.

// The Discord user id of the Raid-Helper bot — its messages are the Raid-Helper
// events in a channel (utils/raidhelper/channelEvents.js, commands/setup/signup.js).
const RAIDHELPER_BOT_ID = "579155972115660803";

// Visual identity: accent used for the colour bar on bot embeds, matching the
// admin web UI's --accent token (violet/cyan redesign, 2026-07).
const EMBED_ACCENT_COLOR = 0x8a7cff;

// Accent bars of raid 1, 2, ... of a raid group on the group's softres card (services/loot/softresStatus.js, #811): raid n
// the n-th tone, eight raids eight colours, a ninth starts over — the same raid number always gets the same colour (a
// single list outside a group keeps the event's own colour, services/events/embedLook.js). Muted, mid-light tones that read
// on Discord's light and dark theme, hues far apart, taken from the cloth of Blizzard's banners and tabards: steel blue,
// rust, moss, wine, slate, leather, dark teal, olive. No gold (the item colours' place), no violet/cyan (the old look), no
// bright web palette.
const RAID_GROUP_COLORS = Object.freeze([0x4f7cac, 0xb5523b, 0x5b8c5a, 0xa0566e, 0x6c7a89, 0x8a6d4e, 0x3f7f7a, 0x7d7a3e]);

// How long an ephemeral bot reply stays before it is deleted (utils/discord/reply.js).
const REPLY_DELETE_AFTER_MS = 60000;

// The multi-step /apply flow (utils/recruitment/applicationState.js): a pending application
// is dropped after 30 minutes — the modal has to be submitted promptly — and a
// sweep looks for such leftovers every 5 minutes.
const APPLICATION_STALE_AFTER_MS = 30 * 60 * 1000;
const APPLICATION_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

// Hard cap on one raid-helper.xyz request (classes/raidhelper.js): the service
// sometimes accepts the connection and never answers.
const RAIDHELPER_REQUEST_TIMEOUT_MS = 20000;

// Raid-Helper allows 1000 requests per API key in a rolling 24 hours; after
// that it answers HTTP 429 to everything, a signup included (utils/raidhelper/
// budget.js). The bot stops itself well before: background jobs at `background`,
// page loads and bot commands at `read`, writes (create an event, sign up) at
// `write`. The gap to `limit` is left for the dev instances, which share the key
// and get `dev` requests in all — and no background ones unless
// RAIDHELPER_BACKGROUND=1.
const RAIDHELPER_BUDGET = Object.freeze({
    limit: 1000,
    background: 450,
    read: 750,
    write: 850,
    dev: 100,
});

module.exports = {
    RAIDHELPER_BOT_ID,
    EMBED_ACCENT_COLOR,
    RAID_GROUP_COLORS,
    REPLY_DELETE_AFTER_MS,
    APPLICATION_STALE_AFTER_MS,
    APPLICATION_SWEEP_INTERVAL_MS,
    RAIDHELPER_REQUEST_TIMEOUT_MS,
    RAIDHELPER_BUDGET,
};
