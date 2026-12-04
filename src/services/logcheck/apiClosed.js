// A version whose logs Warcraft Logs shows on its site but does not give out over
// the v1 API yet. Seen on forever.warcraftlogs.com (2026-12-04): every call answers
// 404 with {"message":""}, while fresh/vanilla/classic answer theirs. A missing or
// private report is told apart by its message, so once the API opens this stops
// matching by itself.
const { versionLabel } = require("../versions/versionSettings");

const CLOSED_VERSIONS = new Set(["forever"]);

/** Whether a failed WCL request means "the API does not serve this version". */
function isApiClosed(versionId, error) {
    if (!CLOSED_VERSIONS.has(versionId) || !error) return false;
    const response = error.response || {};
    if (Number(response.status || error.status) !== 404) return false;
    const body = response.data === undefined ? error.data : response.data;
    return !(body && (body.message || body.error));
}

/** "WoW Forever" reads "Forever-Logs" in the sentence. */
function apiClosedMessage(versionId) {
    return `Warcraft Logs gibt ${versionLabel(versionId).replace(/^WoW /, "")}-Logs noch nicht über die Schnittstelle heraus.`;
}

module.exports = { isApiClosed, apiClosedMessage };
