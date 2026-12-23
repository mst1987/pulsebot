// Which instance an addon upload and a raid stand for, and whether the two fit.
//
// Several raids on one evening are normal (Onyxia at 19:30, three Barrow Deeps
// raids at 20:30), and their participants overlap. The loot itself knows where it
// dropped: the reported instance and the item ids name it, a raid's own instances
// or its title name the other side. A raid of another instance is never suggested.
const { contentsForText, contentForInstance } = require("../../config/data/raidContent");
const { deriveContent, cleanInstance, VAGUE_INSTANCE } = require("./lootSessionContent");
const eventStore = require("../../stores/events/eventStore");

/** The content ids an upload's loot comes from: the reported instance plus what the items say; [] when unknown. */
function sessionContents(session, versionId = "") {
    const version = versionId || (session && session.gameVersion) || "";
    const reported = cleanInstance(session && session.instance);
    const named = reported && !VAGUE_INSTANCE.test(reported) ? contentForInstance(reported, { versionId: version }) : "";
    const { contentIds } = deriveContent(session && session.items, { versionId: version });
    return [...new Set([named, ...contentIds].filter(Boolean))];
}

/** The content ids a raid is planned for: an own event's instances, else what its title names; [] when unknown. */
function eventContents(eventId, title, versionId = "") {
    const own = eventStore.isOwnEventId(eventId) ? eventStore.getEvent(eventId) : null;
    const ids = own && Array.isArray(own.instanceIds) ? own.instanceIds.map(String).filter(Boolean) : [];
    return ids.length ? ids : contentsForText(title, { versionId });
}

/** "yes" / "no" when both sides are known, else "unknown": a raid nobody can place stays selectable. */
function instanceFit(lootContents, raidContents) {
    if (!lootContents.length || !raidContents.length) return "unknown";
    return raidContents.some((id) => lootContents.includes(id)) ? "yes" : "no";
}

module.exports = { sessionContents, eventContents, instanceFit };
