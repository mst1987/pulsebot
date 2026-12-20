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

module.exports = {
    MAX_REPORTS,
    readAll: () => store.read(),
    writeAll: (data) => store.write(data),
    useFile: (file) => store.useFile(file),
};
