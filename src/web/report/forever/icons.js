// Item and consumable icons of the Forever report view: 22-pixel game icons that
// link to Wowhead (its power.js shows the item tooltip), a count in the corner like
// the action bar, a pale dashed tile for what was missing and a yellow corner for a
// weaker substitute. Icons that are no item carry the page's own tooltip (data-tip).

const { esc } = require("../layout");
const { iconUrl, reportLinks } = require("../widgets");

const QUALITY = { 0: "q0", 1: "q1", 2: "q2", 3: "q3", 4: "q4", 5: "q5" };

function img(icon) {
    return `<img src="${esc(iconUrl(icon))}" alt="" loading="lazy">`;
}

/** The one box for our text and Wowhead's: power.js stays out, report.js loads the text itself. */
const WH = " data-tip-wh data-disable-wowhead-tooltip=\"true\"";
/** The line colours of the tooltip: title, fine, weak, missing, enchant, side note, item qualities. */
const TONES = new Set(["t", "ok", "mid", "bad", "ench", "m", "q0", "q1", "q2", "q3", "q4", "q5"]);

/** The page's tooltip: a title and a side note, or coloured lines (the first one is the plain title as well). */
function tipAttrs(o) {
    const lines = (o.lines || []).filter(([tone, text]) => TONES.has(tone) && text);
    if (lines.length) return ` data-tip="${esc(lines[0][1])}" data-tip-lines="${esc(JSON.stringify(lines))}"`;
    return o.tip ? ` data-tip="${esc(o.tip)}"${o.tipSub ? ` data-tip-sub="${esc(o.tipSub)}"` : ""}` : "";
}

/**
 * One icon.
 * @param {object} o  { icon, itemId, spellId, count, cls, tip, tipSub, label }
 *   itemId/spellId link to Wowhead and take its tooltip; tip/tipSub feed the page's own. With both there is
 *   one box: our text, below it what Wowhead says (data-tip-wh, report.js). `lines` = [[tone, text], …] instead
 *   of tip/tipSub: our text line by line in the game's colours (TONES).
 */
function icon(o) {
    const cls = ["ii", o.cls].filter(Boolean).join(" ");
    const count = o.count > 1 ? `<b>${esc(String(o.count))}</b>` : "";
    const label = o.label ? ` aria-label="${esc(o.label)}"` : "";
    const links = reportLinks();
    const href = o.itemId ? links.wowheadItem(o.itemId) : o.spellId ? links.wowheadSpell(o.spellId) : "";
    const tip = tipAttrs(o);
    if (href) return `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener"${tip}${label}${tip ? WH : ""}>${img(o.icon)}${count}</a>`;
    return `<span class="${cls}"${tip}${label}>${img(o.icon)}${count}</span>`;
}

/** The pale dashed tile for something that was missing; tone "bad" (required) or "mid" (recommended). */
function missing(iconName, tone, tip, tipSub) {
    return icon({ icon: iconName, cls: `miss ${tone || ""}`.trim(), tip, tipSub, label: tip });
}

/**
 * A gear item framed in its quality, linking to Wowhead with its enchant so the tooltip shows it.
 * `extra` is one more class (the grid's "ok" and "gap-…"), `lines` our own text
 * above Wowhead's (as in icon()).
 */
function gearIcon(item, extra = "", lines = []) {
    if (!item || !item.itemId) return "";
    const ench = item.enchant && Number(item.enchant.enchantId) > 0 ? [`ench=${Number(item.enchant.enchantId)}`] : [];
    const href = reportLinks().wowheadItem(item.itemId, ench);
    const cls = ["ii gi", QUALITY[item.quality], extra].filter(Boolean).join(" ");
    const own = tipAttrs({ lines });
    const tip = lines.length ? lines[0][1] : "";
    if (!href) return `<span class="${cls}"${own || ` data-tip="${esc(item.itemName || "")}"`}>${img(item.icon)}</span>`;
    return `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener"${own}${own ? WH : ""} aria-label="${esc([item.itemName, tip].filter(Boolean).join(", "))}">${img(item.icon)}</a>`;
}

module.exports = { icon, missing, gearIcon, QUALITY };
