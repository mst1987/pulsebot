"use strict";

// Parses a Blizzard "Hotfixes" news article (worldofwarcraft.blizzard.com/news)
// into dated sections of single change lines. The article is one long page that
// grows at the top: every day gets an <hr /> plus a gold date paragraph, then
// category paragraphs (<p><strong>Classes</strong></p>) with nested lists whose
// <li><strong>Label</strong><ul>…</ul></li> items name the class, raid, boss ….
//
// Each line keeps its category and label path, so a matcher can look at the
// context ("Dungeons and Raids – Hyjal Summit – Anara Chillwind") and not only
// at the sentence. Developer notes under a line feed its hash but are not shown.

const crypto = require("crypto");

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATE_RE = /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})$/i;
const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "source", "wbr"]);
const BLOCK_TAGS = new Set(["p", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "div", "blockquote", "table", "tr", "td"]);

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };

function decodeEntities(text) {
    return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
        if (code[0] === "#") {
            const num = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            if (!Number.isFinite(num) || num <= 0) return whole;
            return num === 160 ? " " : String.fromCodePoint(num);
        }
        const named = NAMED_ENTITIES[code.toLowerCase()];
        return named === undefined ? whole : named;
    });
}

function cleanText(text) {
    return decodeEntities(text).replace(/\s+/g, " ").trim();
}

/** The article body between the "Hotfixes" heading and the first closing div, or null. */
function extractArticle(html) {
    const source = String(html || "");
    const heading = /Hotfixes\s*<\/strong>\s*<\/h2>/i.exec(source);
    if (!heading) return null;
    const rest = source.slice(heading.index + heading[0].length);
    const end = rest.search(/<\/div>/i);
    return end < 0 ? rest : rest.slice(0, end);
}

/** A small, forgiving tag tree: { tag, children } nodes and { text } leaves. */
function parseTree(html) {
    const root = { tag: "root", children: [] };
    const stack = [root];
    const tagRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
    let last = 0;
    let m;
    const top = () => stack[stack.length - 1];
    while ((m = tagRe.exec(html))) {
        if (m.index > last) top().children.push({ text: html.slice(last, m.index) });
        last = tagRe.lastIndex;
        if (!m[2]) continue; // comment
        const tag = m[2].toLowerCase();
        const closing = m[1] === "/";
        if (closing) {
            const at = stack.map((n) => n.tag).lastIndexOf(tag);
            if (at > 0) stack.length = at;
            continue;
        }
        const node = { tag, children: [] };
        // A new list item or paragraph closes an open one of the same kind
        // (HTML lets authors leave </li> and </p> out).
        if ((tag === "li" || tag === "p") && top().tag === tag) stack.pop();
        top().children.push(node);
        if (!VOID_TAGS.has(tag) && m[3] !== "/") stack.push(node);
    }
    if (last < html.length) top().children.push({ text: html.slice(last) });
    return root;
}

/** The plain text of a node, block children included. */
function textOf(node) {
    if (node.text !== undefined) return node.text;
    if (node.tag === "br") return " ";
    return node.children.map(textOf).join(node.tag && BLOCK_TAGS.has(node.tag) ? " " : "");
}

/** The node's own text without nested lists. */
function ownText(node) {
    return cleanText(node.children.filter((c) => !(c.tag === "ul" || c.tag === "ol")).map(textOf).join(""));
}

/** True when every non-blank piece of the node's own content sits in <strong>/<b>. */
function isOnlyStrong(node) {
    const own = node.children.filter((c) => !(c.tag === "ul" || c.tag === "ol"));
    let strong = false;
    for (const child of own) {
        if (child.text !== undefined) {
            if (cleanText(child.text)) return false;
        } else if (child.tag === "strong" || child.tag === "b") {
            if (cleanText(textOf(child))) strong = true;
        } else if (child.tag === "span" || child.tag === "a") {
            if (!isOnlyStrong(child)) return false;
            strong = true;
        } else if (child.tag !== "br") {
            if (cleanText(textOf(child))) return false;
        }
    }
    return strong;
}

function hash(text) {
    return crypto.createHash("sha1").update(text).digest("hex").slice(0, 12);
}

function isoDate(text) {
    const m = DATE_RE.exec(cleanText(text));
    if (!m) return null;
    const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    return `${m[3]}-${String(month).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
}

function makeLine({ text, category, labels, game, notes }) {
    const prefix = labels.length ? labels.join(" – ") : category;
    const display = prefix ? `${prefix}: ${text}` : text;
    return {
        text,
        category,
        labels: [...labels],
        game,
        display,
        hash: hash([game, category, labels.join("|"), text, ...(notes || [])].join("\n")),
    };
}

/**
 * Splits the article into { date, title, hash, lines } sections, newest first
 * (the order of the page). `gameHeadings` are category names that switch the
 * game context (the Classic page mixes several games); null keeps it empty.
 */
function parseHotfixes(html, { gameHeadings = null } = {}) {
    const article = extractArticle(html);
    if (article === null) return [];
    const tree = parseTree(article);
    const sections = [];
    let section = null;
    let category = "";
    let game = "";

    const isGameHeading = (text) => Array.isArray(gameHeadings) && gameHeadings.some((re) => re.test(text));

    function walkList(list, labels) {
        for (const li of list.children) {
            if (li.tag !== "li") continue;
            const lists = li.children.filter((c) => c.tag === "ul" || c.tag === "ol");
            const text = ownText(li);
            if (!text) {
                for (const sub of lists) walkList(sub, labels);
            } else if (isOnlyStrong(li) && lists.length) {
                for (const sub of lists) walkList(sub, [...labels, text]);
            } else {
                const notes = lists.map((sub) => cleanText(textOf(sub))).filter(Boolean);
                section.lines.push(makeLine({ text, category, labels, game, notes }));
            }
        }
    }

    for (const node of tree.children) {
        if (node.text !== undefined || !node.tag) continue;
        const text = cleanText(textOf(node));
        if (node.tag === "p" || /^h[3-6]$/.test(node.tag)) {
            if (!text) continue;
            const date = isoDate(text);
            if (date) {
                section = { date, title: `Hotfixes ${text}`, lines: [] };
                sections.push(section);
                category = "";
                game = "";
                continue;
            }
            if (!section) continue;
            if (isOnlyStrong(node)) {
                if (isGameHeading(text)) {
                    game = text;
                    category = "";
                } else {
                    category = text;
                }
                continue;
            }
            section.lines.push(makeLine({ text, category, labels: [], game }));
        } else if ((node.tag === "ul" || node.tag === "ol") && section) {
            walkList(node, []);
        }
    }
    for (const s of sections) s.hash = hash(s.lines.map((l) => l.hash).join(","));
    return sections;
}

module.exports = { parseHotfixes, extractArticle, decodeEntities, isoDate, _parseTree: parseTree };
