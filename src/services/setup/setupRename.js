// A raider's character got its right name (services/characters/characterEdit.js):
// the setups of the coming raids show it too - the draft, the bench, "Angemeldet"
// and the approved lineup, and with them the posted message.
//
// Only the name changes, nobody moves: the places, the approval and the valuation
// stay, and no DM goes out (setupMessage.placementSignature has no name). The
// version counts up all the same, so an editor open elsewhere fetches the setup
// again instead of saving the old name back. Raids that are over keep what was posted.
const eventStore = require("../../stores/events/eventStore");
const { versionOfEvent } = require("../versions/mainVersion");
const { nameKeyOf } = require("../../utils/loot/lootImport");

/** A raid that began this evening is still being played. */
const RUNNING_SECONDS = 12 * 3600;

/** `value` with every entry of this raider that plays `fromKey` renamed; the same object when there is none. */
function renamed(value, userId, fromKey, toName) {
    if (Array.isArray(value)) {
        const list = value.map((v) => renamed(v, userId, fromKey, toName));
        return list.some((v, i) => v !== value[i]) ? list : value;
    }
    if (!value || typeof value !== "object") return value;
    let out = value;
    for (const [key, v] of Object.entries(value)) {
        const next = key === "character" && String(value.userId || "") === userId && typeof v === "string" && v && nameKeyOf(v) === fromKey
            ? toName
            : renamed(v, userId, fromKey, toName);
        if (next !== v) out = { ...(out === value ? value : out), [key]: next };
    }
    return out;
}

/** The setup with the new name as its next version, or null when it does not name the character. */
function renamedSetup(setup, userId, fromKey, toName) {
    const next = renamed(setup, String(userId), fromKey, toName);
    if (next === setup) return null;
    const version = (Number(setup.version) || 0) + 1;
    // the approved lineup moves along only while it is the stored one; an older one keeps its number
    const approvedIsCurrent = !!setup.approved && Number(setup.approved.version) === Number(setup.version);
    return {
        ...next,
        version,
        ...(Number(setup.approvedVersion) === Number(setup.version) ? { approvedVersion: version } : {}),
        ...(approvedIsCurrent ? { approved: { ...next.approved, version } } : {}),
        ...(setup.explanation && Number(setup.explanation.version) === Number(setup.version) ? { explanation: { ...setup.explanation, version } } : {}),
    };
}

/**
 * Rename one raider's character in the setups of the coming raids of its game version.
 * @param {string} userId
 * @param {{ fromKey: string, toName: string, versionId: string }} change  editCharacter's `renamed`
 * @returns {string[]} the events whose setup changed
 */
function renameInSetups(userId, { fromKey, toName, versionId }, { now = Date.now() } = {}) {
    const nameKey = nameKeyOf(fromKey);
    const uid = String(userId || "");
    if (!uid || !nameKey || !toName) return [];
    const events = eventStore.listEvents("", { siblings: true, sinceSeconds: Math.floor(now / 1000) - RUNNING_SECONDS, where: (e) => !!e.setup });
    const changed = [];
    for (const event of events) {
        if (versionOfEvent(event) !== versionId) continue;
        const setup = renamedSetup(event.setup, uid, nameKey, toName);
        if (!setup) continue;
        eventStore.setEventSetup(event.id, setup);
        changed.push(event.id);
        if (event.setupPost && event.setupPost.messageId) redrawMessage(event.id);
    }
    return changed;
}

/** The posted setup message follows a moment later; a failed edit stands in the editor like every other. */
function redrawMessage(eventId) {
    // required here: the message needs the Discord client, the rename of a profile does not
    require("./setupMessage").scheduleSetupEdit(eventId);
}

module.exports = { renameInSetups, renamedSetup };
