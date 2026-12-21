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

/**
 * One icon.
 * @param {object} o  { icon, itemId, spellId, count, cls, tip, tipSub, label }
 *   itemId/spellId link to Wowhead and take its tooltip; tip/tipSub feed the page's own. With both,
 *   Wowhead's opens above the icon and our short text below it (data-tip-below).
 */
function icon(o) {
    const cls = ["ii", o.cls].filter(Boolean).join(" ");
    const count = o.count > 1 ? `<b>${esc(String(o.count))}</b>` : "";
    const label = o.label ? ` aria-label="${esc(o.label)}"` : "";
    const links = reportLinks();
    const href = o.itemId ? links.wowheadItem(o.itemId) : o.spellId ? links.wowheadSpell(o.spellId) : "";
    const tip = o.tip ? ` data-tip="${esc(o.tip)}"${o.tipSub ? ` data-tip-sub="${esc(o.tipSub)}"` : ""}` : "";
    if (href) return `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener"${tip}${label}${tip ? " data-tip-below" : ""}>${img(o.icon)}${count}</a>`;
    return `<span class="${cls}"${tip}${label}>${img(o.icon)}${count}</span>`;
}

/** The pale dashed tile for something that was missing; tone "bad" (required) or "mid" (recommended). */
function missing(iconName, tone, tip, tipSub) {
    return icon({ icon: iconName, cls: `miss ${tone || ""}`.trim(), tip, tipSub, label: tip });
}

/**
 * A gear item framed in its quality, linking to Wowhead with its enchant so the tooltip shows it.
 * `extra` is one more class (the grid's "ok" and "gap-…"), `tip`/`tipSub` our own short text below it.
 */
function gearIcon(item, extra = "", tip = "", tipSub = "") {
    if (!item || !item.itemId) return "";
    const ench = item.enchant && Number(item.enchant.enchantId) > 0 ? [`ench=${Number(item.enchant.enchantId)}`] : [];
    const href = reportLinks().wowheadItem(item.itemId, ench);
    const cls = ["ii gi", QUALITY[item.quality], extra].filter(Boolean).join(" ");
    const own = tip ? ` data-tip="${esc(tip)}"${tipSub ? ` data-tip-sub="${esc(tipSub)}"` : ""}` : "";
    if (!href) return `<span class="${cls}"${own || ` data-tip="${esc(item.itemName || "")}"`}>${img(item.icon)}</span>`;
    return `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener"${own}${own ? " data-tip-below" : ""} aria-label="${esc([item.itemName, tip].filter(Boolean).join(", "))}">${img(item.icon)}</a>`;
}

module.exports = { icon, missing, gearIcon, QUALITY };
