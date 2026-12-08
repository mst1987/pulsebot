// Icon names from the community listfile of wowdev/wow-listfile ("<FileDataID>;<path>" per line). Only
// interface/icons/*.blp counts; the name is the file name in lowercase without extension, as the web client
// builds icon URLs from it. Unknown ids get the question mark icon.

const FALLBACK_ICON = "inv_misc_questionmark";
const ICON_PATH = /^interface\/icons\/([^/]+)\.blp$/i;

/** Map FileDataID -> icon name from the listfile text. */
function parseListfile(text) {
    const icons = new Map();
    for (const line of text.split("\n")) {
        const sep = line.indexOf(";");
        if (sep < 1) continue;
        const match = ICON_PATH.exec(line.slice(sep + 1).trim());
        const id = Number(line.slice(0, sep));
        if (match && Number.isInteger(id) && id > 0) icons.set(id, match[1].toLowerCase());
    }
    return icons;
}

/** Only the icon lines of a listfile text (the full file is ~150 MB, the cache keeps this part). */
function iconLines(text) {
    return text.split("\n").filter((line) => ICON_PATH.test(line.slice(line.indexOf(";") + 1).trim())).join("\n");
}

const iconName = (icons, fileDataId) => icons.get(fileDataId) || FALLBACK_ICON;

module.exports = { parseListfile, iconLines, iconName, FALLBACK_ICON };
