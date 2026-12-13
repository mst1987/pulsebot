// One in-process lock per report for posting the message with the evaluation
// buttons: the log intake (logChannel.js) and the guild fetch (wclGuildPost.js,
// also its catch-up) both await Discord and Warcraft Logs between "is there a
// message yet?" and the post, so without it a webhook message arriving while the
// fetch posts the same report (or the same link twice in the intake) posts twice.
// Whoever does not get the lock skips; whoever gets it reads the log again and
// checks its message before posting, and releases it in `finally`.

const held = new Set();

function keyOf(reportId) {
    return String(reportId || "").trim();
}

/** Take the lock of a report; false when someone already holds it (or no id). */
function tryLock(reportId) {
    const key = keyOf(reportId);
    if (!key || held.has(key)) return false;
    held.add(key);
    return true;
}

/** Release the lock of a report. */
function unlock(reportId) {
    held.delete(keyOf(reportId));
}

/** Whether a report's lock is held (for tests and diagnostics). */
function isLocked(reportId) {
    return held.has(keyOf(reportId));
}

module.exports = { tryLock, unlock, isLocked };
