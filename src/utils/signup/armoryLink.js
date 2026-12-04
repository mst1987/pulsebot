// What the orga pastes to say which character is meant: a name ("Devi Re") or
// the link of its page - the official armory, classic-armory.org, Warcraft Logs,
// whatever has the character at the end of the path. Only read, never opened:
// the lookup itself goes through the Blizzard API (services/characters/characterArmory.js).
//
//   .../de-de/forever/eu/armory/character/devi-re          -> "Devi Re"
//   .../character/eu/tbc-anniversary/thunderstrike/brokk   -> "Brokk" on thunderstrike
//
// Pure.
const { hasRealms } = require("../../config/gameVersions");

/** The path part a character page is under, on every site that has one. */
const PAGE = /^(character|characters|player)$/i;
/** The part that names the game region ("de-de" is a language, not one). */
const REGION = /^(us|eu|kr|tw|cn)$/i;
/** Parts after the name that are tabs of the page, not the name. */
const TABS = new Set(["equipment", "gear", "pve", "pvp", "achievements", "collections", "reputation", "talents", "statistics", "summary"]);

function decoded(part) {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}

/** "devi-re" → "Devi Re": how the game writes a name the link has in lower case. */
function spelled(slug) {
    return slug.split(/[\s-]+/).filter(Boolean).map((part) => {
        const chars = [...part.toLowerCase()];
        return chars[0].toUpperCase() + chars.slice(1).join("");
    }).join(" ");
}

/** Whether the text is a link rather than a name (with or without "https://"). */
function isLink(text) {
    return /^https?:\/\//i.test(text) || /^[\w.-]+\.[a-z]{2,}\//i.test(text);
}

/**
 * The character a typed text means.
 * @param {string} raw  a name or the link of a character page
 * @param {string} versionId  its version: without realms (Forever) the link has only the name
 * @returns {{ name: string, realm: string, region: string, link: boolean } | { error: string }} `realm` = the slug in
 *   the link (or behind the hyphen of "Brokk-Thunderstrike"), `region` = the link's one, "" without
 */
function parseArmoryInput(raw, versionId = "") {
    const text = String(raw || "").trim().slice(0, 400);
    if (!text) return { error: "Bitte einen Namen oder den Link zum Charakter eingeben." };
    if (!isLink(text)) {
        if (!/^\p{L}[\p{L}\s'-]*$/u.test(text)) return { error: "Das ist weder ein Name noch ein Link zu einem Charakter." };
        // how the game writes somebody of another realm; without realms the hyphen belongs to the name
        const [name, ...realm] = hasRealms(versionId) ? text.split("-") : [text];
        return { name: spelled(name), realm: realm.join("-").trim(), region: "", link: false };
    }
    const path = text.replace(/^https?:\/\//i, "").split(/[?#]/)[0];
    const parts = path.split("/").slice(1).map((p) => decoded(p).trim()).filter(Boolean);
    const at = parts.findIndex((p) => PAGE.test(p));
    const rest = at < 0 ? [] : parts.slice(at + 1);
    while (rest.length > 1 && TABS.has(rest[rest.length - 1].toLowerCase())) rest.pop();
    const slug = rest[rest.length - 1] || "";
    // an id ("/character/id/12345") or a page without a character behind it names nobody
    if (!/^\p{L}[\p{L}\s-]*$/u.test(slug)) return { error: "In diesem Link steht kein Charakter. Öffne die Seite des Charakters und kopiere die Adresse." };
    const realm = hasRealms(versionId) && rest.length > 1 ? rest[rest.length - 2].toLowerCase() : "";
    const region = (parts.find((p) => REGION.test(p)) || "").toLowerCase();
    return { name: spelled(slug), realm, region, link: true };
}

module.exports = { parseArmoryInput };
