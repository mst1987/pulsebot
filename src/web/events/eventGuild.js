// Links into one raid land on that raid's server. The web menu shows one server at a time (#925) and a raid of
// another server answers "not found" there, so a Comp link (`/e/<id>/comp`, event and setup messages) or a
// menu page opened fresh with `?event=<id>` (`/raids/detail`, `/signups`, ...) used to show the server that was
// chosen last - often the wrong one. Before such a page is served, the session's active server becomes the
// raid's: only for a logged-in person who may enter that server (guildChoice.mayEnterGuild) and only for a
// server the bot is on. An unknown raid, a server the person may not enter, or a raid already on the active
// server change nothing.
//
// The public event page asks `userOnEventGuild` whether to show the orga its "Edit setup" link: the viewer with
// the rights of the raid's server, whatever server is active, so the link is there before anything switched.
const auth = require("../http/auth");
const { activeGuildFor } = require("../http/activeGuild");
const { mayEnterGuild } = require("../http/guildChoice");
const discord = require("../../services/discord/discord");
const { serverOfEntry } = require("../../services/events/eventServer");

// the id patterns of the page routes: nothing but [A-Za-z0-9_-]
const EVENT_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** The server of the raid `eventId` names, "" for an unknown raid or a malformed id. */
function eventGuildOf(eventId) {
    const id = String(eventId || "").trim();
    return EVENT_ID.test(id) ? serverOfEntry(id) : "";
}

/** Whether the request's person may enter `guildId` and the bot is on it. */
function mayEnter(req, guildId) {
    // optional: tests of the callers mock auth without this export
    const viewer = typeof auth.guildViewerOf === "function" ? auth.guildViewerOf(req) : null;
    if (!viewer || !guildId) return false;
    return discord.listGuilds().some((g) => g.id === guildId) && mayEnterGuild(viewer, guildId);
}

/**
 * Make the raid's server the session's active one (see above).
 * @returns {string} the server switched to, "" when nothing changed
 */
function enterEventGuild(req, eventId) {
    if (typeof auth.setActiveGuild !== "function") return "";
    const guildId = eventGuildOf(eventId);
    if (!guildId || guildId === activeGuildFor(req) || !mayEnter(req, guildId)) return "";
    auth.setActiveGuild(req, guildId);
    return guildId;
}

/**
 * The logged-in user with the rights of the raid's server: `auth.getUser` (an active "Ansicht als" included)
 * when that server is the active one or unknown, else their own rights there (`auth.userForGuild`); null without
 * a login or for a server the person may not enter. `user`: the request's `auth.getUser` when the caller has it.
 * An active "Ansicht als" (`user.viewAs`) is also null on another server: `userForGuild` would hand out the
 * admin's own rights there, not those of the role being looked at.
 */
function userOnEventGuild(req, eventId, user = auth.getUser(req)) {
    if (!user) return null;
    const guildId = eventGuildOf(eventId);
    if (!guildId || guildId === activeGuildFor(req)) return user;
    if (user.viewAs) return null;
    return mayEnter(req, guildId) ? auth.userForGuild(req, guildId) : null;
}

module.exports = { enterEventGuild, userOnEventGuild };
