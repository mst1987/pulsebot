// Detail tables of the Vorbereitung group: gear problems, consumables, drums and
// shadow resistance.
const { esc } = require("../layout");
const { classCell, playerCard, pctCell, badge, barPct, yesNo, colHead, wowheadItemLink } = require("../widgets");

function renderGearPanel(players, linkFor) {
    if (!players || players.length === 0) {
        return "<div class=\"empty\">Keine Gear-Probleme gefunden.</div>";
    }
    const total = players.reduce((n, p) => n + (p.issues || []).length, 0);
    return `<div class="badges">${badge(`${players.length} Spieler`, "", "inv_shield_06")}${badge(`${total} ${total === 1 ? "Problem" : "Probleme"}`, total ? "mid" : "ok")}</div>
      <div class="grid">${players.map((p) => playerCard(p, linkFor(p.name))).join("")}</div>`;
}

const CONS_HOW = "Abdeckung in % der Boss-Kämpfe. Flask und Elixiere schließen sich aus: „Flask/Elixiere“ heißt Flask oder beide Elixiere aktiv.";

const CONS_HOW_STACKING = "Abdeckung in % der Boss-Kämpfe. Elixiere stapeln sich: „Flask/Elixiere“ heißt Flask oder mindestens ein Elixier aktiv.";

/** The words for a consumables result: a version whose elixirs stack (`stacking`) counts one, TBC wants both. */
function consumableWords(consumables) {
    return consumables && consumables.stacking
        ? { how: CONS_HOW_STACKING, buffed: "Flask oder mindestens ein Elixier", share: "Flask oder mindestens einem Elixier", weapon: "Waffe verbessert", oneOf: "mindestens ein Elixier" }
        : { how: CONS_HOW, buffed: "Flask oder beide Elixiere", share: "Flask oder beiden Elixieren", weapon: "Waffe geölt", oneOf: "beide Elixiere" };
}

/** A raider's flask or food that is not the one for the spec: "Flask: worn, besser other". */
const wrongLine = (w) => `${w.kind === "flask" ? "Flask" : "Food"}: ${w.name}, besser ${w.better}`;

/** The table where elixirs stack: their mean number, a weapon nobody can judge as a dash, and what does not fit the spec. */
function renderStackingPanel(consumables, linkFor) {
    const ic = consumables.icons || {};
    const words = consumableWords(consumables);
    const body = consumables.players.map((p) => `<tr>
      <td>${classCell(p, linkFor(p.name))}</td>
      <td>${pctCell(p.flask)}</td>
      <td>${pctCell(p.elixir)}</td>
      <td class="n">${esc(String(p.elixirAvg || 0).replace(".", ","))}</td>
      <td>${barPct(p.buffed)}</td>
      <td>${barPct(p.food)}</td>
      <td>${p.weaponOiled === null ? "–" : yesNo(p.weaponOiled)}</td>
      <td class="sritems">${(p.wrong || []).map((w) => esc(wrongLine(w))).join("<br>") || "–"}</td>
    </tr>`).join("");
    return `<div class="tbox scrollx"><table class="idx">
      <tr><th>Spieler</th><th>${colHead(ic.flask, "Flask")}</th><th>${colHead(ic.battle, "Elixiere")}</th><th class="n" data-tip="Elixiere je Boss-Kampf" data-tip-sub="Im Mittel über die Boss-Kämpfe. Je Wert zählt nur eines, weil nur das stärkste wirkt.">Ø Elixiere</th><th data-tip="${esc(words.buffed)}" data-tip-sub="${esc(words.how)}">Flask/Elixiere</th><th data-tip="Food" data-tip-sub="Anteil der Boss-Kämpfe mit Essensbuff.">${colHead(ic.food, "Food")}</th><th data-tip="${esc(words.weapon)}" data-tip-sub="Öl, Stein oder Gift auf der Waffe beim Pull.">Waffe</th><th data-tip="Passt nicht zum Spec" data-tip-sub="Nur Flask und Food, und nur wo belegt ist, was dem Spec mehr bringt.">Passt nicht</th></tr>
      ${body}
    </table></div>`;
}

function renderConsumablesPanel(consumables, linkFor) {
    const rows = (consumables && consumables.players) || [];
    if (rows.length === 0) return "<div class=\"empty\">Keine Daten.</div>";
    if (consumables.stacking) return renderStackingPanel(consumables, linkFor);
    const ic = (consumables && consumables.icons) || {};
    const body = rows.map((p) => `<tr>
      <td>${classCell(p, linkFor(p.name))}</td>
      <td>${pctCell(p.flask)}</td>
      <td>${pctCell(p.elixir)}</td>
      <td>${barPct(p.buffed)}</td>
      <td>${barPct(p.food)}</td>
      <td>${yesNo(p.weaponOiled)}</td>
    </tr>`).join("");
    return `<div class="tbox"><table class="idx">
      <tr><th>Spieler</th><th>${colHead(ic.flask, "Flask")}</th><th>${colHead(ic.battle, "Elixiere")}</th><th data-tip="Flask oder beide Elixiere" data-tip-sub="${esc(CONS_HOW)}">Flask/Elixiere</th><th data-tip="Food" data-tip-sub="Anteil der Boss-Kämpfe mit Essensbuff.">${colHead(ic.food, "Food")}</th><th>Waffe geölt</th></tr>
      ${body}
    </table></div>`;
}

function renderShadowResiPanel(sr, linkFor) {
    if (!sr || !sr.players || sr.players.length === 0) return "<div class=\"empty\">Kein Mother-Shahraz-Kampf im Report.</div>";
    const body = sr.players.map((p) => {
        const items = p.items.map((it) => {
            const url = wowheadItemLink(it.itemId);
            const text = `${esc(it.itemName)} (+${esc(it.sr)})`;
            return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : text;
        }).join(", ");
        return `<tr><td>${classCell(p, linkFor(p.name))}</td><td class="srval">${esc(p.sr)}</td><td class="sritems">${items || "–"}</td></tr>`;
    }).join("");
    return `<div class="tbox"><table class="idx">
      <tr><th>Spieler</th><th data-tip="Schattenwiderstand aus Gear"${sr.note ? ` data-tip-sub="${esc(sr.note)}"` : ""}>SR (Gear)</th><th>Quellen</th></tr>
      ${body}
    </table></div>`;
}

function renderDrumsPanel(drums, linkFor) {
    const rows = (drums && drums.players) || [];
    if (rows.length === 0) return "<div class=\"empty\">Keine Drums gefunden.</div>";
    const body = rows.map((p) => {
        const parts = Object.entries(p.byType).map(([k, v]) => `${k}: ${v}`).join(", ");
        return `<tr><td>${classCell(p, linkFor(p.name))}</td><td class="srval">${esc(p.total)}</td><td class="sritems">${esc(parts)}</td></tr>`;
    }).join("");
    return `<div class="tbox"><table class="idx">
      <tr><th>Spieler</th><th>${colHead(drums && drums.icon, "Drums gesamt")}</th><th>Aufschlüsselung</th></tr>
      ${body}
    </table></div>`;
}

module.exports = {
    renderGearPanel, CONS_HOW, consumableWords, wrongLine, renderConsumablesPanel, renderShadowResiPanel, renderDrumsPanel,
};
