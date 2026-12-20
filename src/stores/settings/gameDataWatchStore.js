// What the game-data watch (docs/game-data-watch.md) has seen and reported: per source the sections and line
// hashes it knows (`seen`), the last 30 daily reports and when it last ran. Rebuildable - losing it only means the
// next run counts as a first run again (everything seen, the last 14 days reported).
const { dataPath } = require("../../config/paths");
const { createJsonStore } = require("../jsonStore");

const MAX_REPORTS = 30;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const store = createJsonStore({
    file: dataPath("game-data-watch.json"),
    defaults: () => ({ seen: {}, reports: [], lastRun: null }),
    normalize: (data) => {
        const src = isObject(data) ? data : {};
        return {
            seen: isObject(src.seen) ? src.seen : {},
            reports: Array.isArray(src.reports) ? src.reports.filter(isObject).slice(0, MAX_REPORTS) : [],
            lastRun: typeof src.lastRun === "string" ? src.lastRun : null,
        };
    },
});

/** Keeps whether report `id` reached Discord (true / null without a channel / false when posting failed). */
function setPosted(id, posted) {
    const data = store.read();
    const report = data.reports.find((r) => r.id === id);
    if (!report) return false;
    report.posted = posted;
    store.write(data);
    return true;
}

module.exports = {
    MAX_REPORTS,
    readAll: () => store.read(),
    writeAll: (data) => store.write(data),
    setPosted,
    useFile: (file) => store.useFile(file),
};
