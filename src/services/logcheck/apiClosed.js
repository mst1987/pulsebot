// Two ways Warcraft Logs refuses a version's logs over its API, each told apart
// from a missing or private report so the caller can say what to do.
//
// 1. Closed: the site shows the logs but the v1 API does not give them out. Seen on
//    forever.warcraftlogs.com until the Forever raids opened (2026-12-04): every call
//    answered 404 with {"message":""}. Forever is open since 2026-12-09, so no version
//    is listed any more; the mechanism stays for the next version that starts closed.
//    A missing or private report is told apart by its message, so once an API opens
//    this stops matching by itself.
// 2. Key not opted in: the Forever API serves only keys that were switched over to the
//    new rate limits on the WCL profile page; any other key gets a 401 with
//    {"error":"To use the WoW Forever API, the API key must be opted into the new API
//    rate limits..."}. That is a step for whoever owns the key, not a broken link.
const { versionLabel } = require("../versions/versionSettings");

const CLOSED_VERSIONS = new Set();

const bodyOf = (error) => {
    const response = error.response || {};
    return response.data === undefined ? error.data : response.data;
};
const statusOf = (error) => Number((error.response && error.response.status) || error.status);

/**
 * Whether a failed WCL request means "the API does not serve this version".
 * @param {string} versionId
 * @param {object} error
 * @param {Set<string>} [closed] the versions that start closed (tests pass their own)
 */
function isApiClosed(versionId, error, closed = CLOSED_VERSIONS) {
    if (!error || !closed.has(versionId)) return false;
    if (statusOf(error) !== 404) return false;
    const body = bodyOf(error);
    return !(body && (body.message || body.error));
}

/** "WoW Forever" reads "Forever-Logs" in the sentence. */
function apiClosedMessage(versionId) {
    return `Warcraft Logs gibt ${versionLabel(versionId).replace(/^WoW /, "")}-Logs noch nicht über die Schnittstelle heraus.`;
}

const OPT_IN = /opted into the new API rate limits/i;

/** Whether a failed WCL request is the 401 "this key is not opted into the new API". */
function isKeyNotOptedIn(error) {
    if (!error || statusOf(error) !== 401) return false;
    const body = bodyOf(error);
    const text = body && typeof body === "object" ? String(body.error || body.message || "") : String(body || "");
    return OPT_IN.test(text) || OPT_IN.test(String(error.message || ""));
}

/**
 * What the key owner has to do, on the WCL site that refused (the version's v1
 * site, "https://forever.warcraftlogs.com"); without one the Forever site, the
 * only one that asks for this so far.
 */
function keyOptInMessage(site) {
    const host = String(site || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "") || "forever.warcraftlogs.com";
    return `Warcraft Logs nimmt den API-Schlüssel hier noch nicht an: Schlüssel auf ${host}/profile freischalten (neue API-Ratenlimits).`;
}

module.exports = { isApiClosed, apiClosedMessage, isKeyNotOptedIn, keyOptInMessage };
