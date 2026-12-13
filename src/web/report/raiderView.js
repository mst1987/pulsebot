// Sicht Raider: one card per raider with four sections, the paperdoll, the send
// dialog, and the role filter above the cards.
const { CLASS_COLORS } = require("../../utils/setup/setupView");
const { plural } = require("../../utils/text");
const { fmtTime, PX_PER_SEC } = require("./charts");
const { ICONS } = require("./adminChrome");
const { esc } = require("./layout");
const { wowheadItemLink, iconUrl, classIconUrl, expBtn, tile, badge, LINE, ibtn, armoryLink, dlgClose, detailDialog, barCell, barPct, hicon, iconTile, iconRow, classColorOf, fmtK, fmtSecs, naCell, num } = require("./widgets");
const { consumableWords, wrongLine } = require("./panels/consumables");
const { potionCells } = require("./panels/potions");
const { INFERRED_HOW } = require("./panels/buffs");
const { playerFights, renderPlayerTimeline } = require("./bossView");
const { IMPACT_LABEL, IMPACT_TONE, recBlock } = require("./recommendations");
const { QUALITY_COLOR, wowheadItemUrl, gearItemsOf, itemCount, itemRows, miniIcons } = require("./recItems");
const { IMPACT_MARK, DM_TEXT_MAX } = require("../logcheck/recommendationSend");
const { abilityIcon } = require("./panels/damage");
const { RPB_ACTIVITY_HOW, spellTiles } = require("./panels/rpb");
const { ROLE_LABEL, gearChecks } = require("./context");
const { formatGermanDateTime } = require("../../utils/time");

// ---- Sicht Raider: one card per raider ------------------------------------------

/** The armory paperdoll (character-sheet layout) with the mean item level, or a note without one. */
function paperdoll(p) {
    const color = CLASS_COLORS[p.type] || "#ddd";
    if (!(p.armory || []).length) return "<div class=\"empty\">Keine Ausrüstung im Log.</div>";
    const bySlot = {};
    for (const it of p.armory || []) bySlot[it.slot] = it;
    const avgIlvl = meanItemLevel(p);
    const LEFT = [0, 1, 2, 14, 4, 8];
    const RIGHT = [9, 5, 6, 7, 10, 11, 12, 13];
    const BOTTOM = [15, 16, 17];
    return `<div class="doll" style="--cc:${color}">
        <div class="pd-col pd-col-left">${LEFT.map((s) => paperdollSlot(bySlot[s], "left")).join("")}</div>
        <div class="pd-center">
          <div class="portrait" style="--cc:${color}"><img src="${esc(classIconUrl(p.type))}" alt=""></div>
          <div class="ilvl-badge"><b>${avgIlvl}</b><span>Ø iLvl</span></div>
        </div>
        <div class="pd-col pd-col-right">${RIGHT.map((s) => paperdollSlot(bySlot[s], "right")).join("")}</div>
      </div>
      <div class="doll-bottom">${BOTTOM.map((s) => paperdollSlot(bySlot[s], "bottom")).join("")}</div>`;
}

function meanItemLevel(p) {
    const ilvls = (p.armory || []).map((i) => i.itemLevel).filter((n) => n > 0);
    return ilvls.length ? Math.round(ilvls.reduce((a, b) => a + b, 0) / ilvls.length) : 0;
}

/** One key/value line of a box. */
function kv(icon, label, right, attrs = "") {
    return `<div class="kv"${attrs}><span class="k">${icon ? hicon(icon, "") : ""}<span>${label}</span></span>${right}</div>`;
}

/** A box of the raider sections: head with icon, title and one badge, then its lines. */
function infoBox(icon, title, headBadge, rows) {
    return `<div class="box"><div class="box-head">${hicon(icon, "")}<b>${esc(title)}</b>${headBadge || ""}</div>${rows || "<div class=\"kv mute\">Keine Daten.</div>"}</div>`;
}

/** Vorbereitung of one raider: gear problems, consumables, buffs as three boxes. { count, tone, badge, html, dialogs } */
function raiderPrep(ctx, p, i) {
    const { report } = ctx;
    const name = p.name;
    const issues = ((ctx.gearByName.get(name) || {}).issues || p.issues || []);
    const high = issues.some((x) => x.severity === "high");
    const boxes = [];
    let dialogs = "";

    // Gear: only the problem items, the paperdoll behind "Ausrüstung"
    const gearRows = issues.map((it) => {
        const inner = `${it.icon ? hicon(it.icon, "") : ""}<span>${esc(it.itemName)}</span>`;
        const url = it.itemId ? wowheadItemLink(it.itemId) : "";
        const label = url ? `<a class="item" href="${esc(url)}" target="_blank" rel="noopener">${inner}</a>` : inner;
        return `<div class="kv"><span class="k">${label}</span>${badge(it.label, it.severity === "high" ? "bad" : "mid")}</div>`;
    }).join("");
    const armory = (p.armory || []).length;
    const gearFoot = armory
        ? `<div class="kv"><span class="k mute"><span>Ø Itemlevel ${meanItemLevel(p)} · ${armory} Slots</span></span><button type="button" class="btn btn-ghost btn-sm" data-dialog="dlg-pd-${i}">${hicon("inv_shield_06", "")}Ausrüstung</button></div>`
        : "<div class=\"kv mute\"><span class=\"k\"><span>Keine Ausrüstung im Log.</span></span></div>";
    boxes.push(infoBox("inv_shield_06", "Gear", issues.length ? badge(plural(issues.length, "Problem", "Probleme"), high ? "bad" : "mid") : badge("ok", "ok"), gearRows + gearFoot));
    if (armory) {
        dialogs += detailDialog(`pd-${i}`, "inv_shield_06", "", `Ausrüstung · <span class="cn" style="--cc:${esc(classColorOf(p.type) || "var(--text)")}">${esc(name)}</span>`, `${name} › Vorbereitung › Ausrüstung · beim Pull gesehen`, paperdoll(p));
    }

    // Consumables
    const cons = ctx.consByName.get(name);
    const pot = ctx.potByName.get(name) || p.potions || {};
    const ic = report.icons || {};
    const consIcons = (report.consumables && report.consumables.icons) || ic;
    let consRows = "";
    if (cons) {
        const words = consumableWords(report.consumables);
        consRows += kv(consIcons.flask || "inv_alchemy_endlessflask_05", "Flask / Elixiere", barPct(cons.buffed, words.buffed, words.how));
        consRows += kv(consIcons.food, "Food", barPct(cons.food));
        if (cons.weaponOiled !== null) consRows += kv("", words.weapon, cons.weaponOiled ? badge("ja", "ok") : badge("nein", "mid"));
        for (const w of cons.wrong || []) consRows += `<div class="kv mute"><span class="k"><span>${esc(wrongLine(w))}</span></span></div>`;
    }
    const hasPotionData = !!(report.potions && report.potions.players && report.potions.players.length);
    if (hasPotionData) {
        const byType = pot.byType || {};
        const types = ((report.potions && report.potions.types) || []).filter((t) => byType[t.key]).sort((a, b) => byType[b.key] - byType[a.key]);
        const groups = report.potions.groups;
        const total = groups ? pot.total || 0 : pot.total || (pot.destruction || 0) + (pot.haste || 0) + (pot.mana || 0);
        const byGroup = groups ? groups.map((g) => `${g.label} ${pot[g.key] || 0}`).join(" · ") : `Zerstörung ${pot.destruction || 0} · Hast ${pot.haste || 0} · Mana ${pot.mana || 0}`;
        consRows += `<div class="kv"><span class="k">${hicon(ic.mana || "inv_potion_137", "")}<span>Tränke</span></span><span class="mono" data-tip="Tränke" data-tip-sub="${esc(byGroup)}"><span class="potions">${potionCells(ic, pot, groups)}</span></span>${types.length ? badge(`${types[0].label} ${byType[types[0].key]}`, "") : badge(String(total), "", "", true)}</div>`;
    } else if (!ctx.ran || ctx.ran.has("potions")) {
        // only where the version's rule set counts potions at all (#747)
        consRows += kv("inv_potion_137", "Tränke", "<span class=\"mute\" data-tip=\"Noch keine CLA-Auswertung für diesen Log\">nicht ausgewertet</span>");
    }
    const drums = ctx.drumsByName.get(name);
    if (drums) consRows += kv(report.drums && report.drums.icon, "Drums", `<span class="mono" data-tip="Drums" data-tip-sub="${esc(Object.entries(drums.byType || {}).map(([k, v]) => `${k}: ${v}`).join(", "))}">${esc(drums.total)}</span>`);
    const sr = ctx.srByName.get(name);
    if (sr) consRows += kv("spell_shadow_antishadow", "Shadow-Resi", `<span class="mono" data-tip="Schattenwiderstand aus Gear" data-tip-sub="${esc((sr.items || []).map((it) => `${it.itemName} (+${it.sr})`).join(", ") || "–")}">${esc(sr.sr)}</span>`);
    boxes.push(infoBox("inv_alchemy_endlessflask_05", "Consumables", cons ? (cons.buffed >= 90 ? badge("ok", "ok") : badge(`${cons.buffed} %`, cons.buffed < 50 ? "bad" : "mid")) : "", consRows));

    // Buffs: one line per buff with its bar, "?" for a buff the log cannot prove
    const b = ctx.buffsByName.get(name);
    if (b) {
        const cols = ((report.raidBuffs && report.raidBuffs.rows) || []).filter((r) => r.expected || r.seenPlayers > 0 || (r.unknown || 0) > 0);
        const rows = cols.map((r) => {
            const c = b.buffs && b.buffs[r.key];
            if (!c) return "";
            const counts = `${c.full}× da, ${c.late || 0}× spät gesetzt, ${c.partial}× nicht durchgehend, ${c.none}× gefehlt${c.unknown ? `, ${c.unknown}× nicht nachweisbar` : ""}`;
            let right;
            if (c.wrong) right = badge(`${c.wrong}× falsche Rolle`, "mid");
            else if (!c.expected && c.unknown) right = `<span class="badge count" data-tip="${esc(r.label)}: nicht nachweisbar" data-tip-sub="${esc(INFERRED_HOW)}">?</span><span class="mute">nicht nachweisbar</span>`;
            else if (!c.expected) right = badge("nicht erwartet", "");
            else right = `${barPct(c.pct, r.label, counts)}${c.unknown ? `<span class="badge count" data-tip="${esc(`${c.unknown}× nicht nachweisbar`)}" data-tip-sub="${esc(INFERRED_HOW)}">?</span>` : ""}`;
            return kv(r.icon, esc(r.label), right, ` data-tip="${esc(r.label)}" data-tip-sub="${esc(`${r.provider}. ${counts}`)}"`);
        }).join("");
        const buffIssuesN = (b.missing || 0) + (b.partial || 0) + (b.late || 0) + (b.wrong || 0);
        boxes.push(infoBox("spell_magic_greaterblessingofkings", "Buffs", buffIssuesN ? badge(`${buffIssuesN} lückenhaft`, (b.missing || 0) >= 2 ? "bad" : "mid") : badge("alle da", "ok"), rows));
    }

    const problems = issues.length + (b ? (b.missing || 0) : 0) + (cons && cons.buffed < 90 ? 1 : 0);
    const tone = high || (b && b.missing >= 2) || (cons && cons.buffed < 50) ? "bad" : problems ? "mid" : "ok";
    const headBadge = issues.length ? badge(plural(issues.length, "Gear-Problem", "Gear-Probleme"), high ? "bad" : "mid") : b && b.missing ? badge(`Buff fehlte ${b.missing}×`, "mid") : badge("vorbereitet", "ok");
    return { count: problems ? String(problems) : "ok", tone, badge: headBadge, html: `<div class="cols3">${boxes.join("")}</div>`, dialogs };
}

/** Leistung of one raider: activity & cooldowns, totems, healing & mana, the RPB's spells and cooldowns. */
function raiderPerf(ctx, p) {
    const name = p.name;
    const act = ctx.actByName.get(name);
    const cd = ctx.cdByName.get(name);
    const tot = ctx.totByName.get(name);
    const h = ctx.healByName.get(name);
    const rAct = ctx.rpbActByName.get(name);
    const use = ctx.rpbUseByName.get(name);
    const boxes = [];
    if (act || cd) {
        let rows = "";
        if (act) {
            rows += kv("inv_misc_pocketwatch_02", "Aktivität", barPct(act.activeAvg, "Anteil der Kampfzeit mit laufenden Zaubern oder Angriffen", "Im Mittel über die Kämpfe, bis zum eigenen Tod."));
            rows += kv("", "Lücken", `<span class="mono" data-tip="Lücken" data-tip-sub="${esc(`unerklärt ${fmtTime(act.unexplainedMs)}${act.mechanicMs ? ` · durch Mechanik ${fmtTime(act.mechanicMs)}` : ""}`)}">${esc(act.gaps)} · längste ${fmtTime(act.longestGap)}</span>`);
        }
        if (cd) {
            rows += kv("ability_rogue_preparation", "Cooldowns", cd.usedPct === null || cd.usedPct === undefined ? naCell("", "–") : barPct(cd.usedPct, "Genutzte Cooldowns gegen die möglichen", `${cd.uses} von ${cd.possible} möglichen Einsätzen`));
            rows += kv("spell_nature_bloodlust", "Ø erster Einsatz", `<span class="mono">${cd.avgFirstAtMs === null || cd.avgFirstAtMs === undefined ? "–" : fmtTime(cd.avgFirstAtMs)}</span>${badge(`${cd.stacked} im Lust`, "")}`);
        }
        const low = act && act.activeAvg < 85;
        boxes.push(infoBox("inv_misc_pocketwatch_02", "Aktivität & Cooldowns", act ? badge(`${act.activeAvg} %`, act.activeAvg >= 95 ? "ok" : low ? "mid" : "") : "", rows));
    }
    if (tot) {
        const rows = kv("spell_nature_windfury", "Windfury Ø", tot.wfUptimeAvg === null || tot.wfUptimeAvg === undefined ? naCell("", "–") : barPct(tot.wfUptimeAvg))
            + kv("", "Twisting", `<span class="mono">${esc(tot.twistingFights)} von ${esc(tot.wfFights)} Kämpfen</span>`)
            + kv("", "Downtime", `<span class="mono">${fmtTime(tot.downtimeMs)} · ${esc(tot.gapCount)} Lücken</span>`);
        boxes.push(infoBox("spell_nature_windfury", "Totems", tot.gapCount ? badge(`${tot.gapCount} Lücken`, tot.gapCount >= 3 ? "mid" : "") : badge("ok", "ok"), rows));
    }
    if (h) {
        const late = (h.potionPcts || []).filter((x) => x <= 15).length;
        let rows = kv("spell_holy_flashheal", "Heilung", `<span class="mono">${fmtK(h.healingTotal)}</span><span class="mute">in ${plural(h.fights, "Kampf", "Kämpfen")}</span>`)
            + kv("", "Overheal", barCell(`${h.overhealPct} %`, h.overhealPct, h.overhealPct >= 50 ? "high" : h.overhealPct >= 35 ? "medium" : "", "Anteil der Heilung über volle Lebenspunkte", `Ab 35 % gelb, ab 50 % rot.${h.topOverheal ? ` Am meisten: ${h.topOverheal.name} (${h.topOverheal.overhealPct} %).` : ""}`));
        if (h.manaMinAvg !== null && h.manaMinAvg !== undefined) rows += kv("inv_potion_137", "Ø Mana-Tiefstand", `<span class="mono">${esc(h.manaMinAvg)} %</span>${h.manaLowFights ? badge(`${h.manaLowFights}× unter 10 %`, "bad") : ""}`);
        rows += kv("", "Manatränke", `<span class="mono">${esc(h.potions)}</span>${late ? badge(`${late}× spät`, "mid") : ""}${h.potionMissingFights ? badge(`${h.potionMissingFights}× keiner`, "mid") : ""}`);
        rows += kv("spell_holy_dispelmagic", "Dispels", `<span class="mono">${esc(h.dispels)}${h.avgReactionMs !== null && h.avgReactionMs !== undefined ? ` · Ø ${fmtSecs(h.avgReactionMs)}` : ""}</span>`);
        rows += (h.shields || []).map((s) => kv(s.icon, `${esc(s.label)} auf dem Tank`, barPct(s.uptimeAvg))).join("");
        boxes.push(infoBox("spell_holy_flashheal", "Heilung & Mana", h.manaLowFights ? badge(`${h.manaLowFights}× unter 10 % Mana`, "bad") : badge(`Overheal ${h.overhealPct} %`, h.overhealPct >= 35 ? "mid" : ""), rows));
    }
    if (rAct || use) {
        let rows = "";
        if (rAct) {
            rows += kv("inv_misc_pocketwatch_02", "Aktiv (RPB)", barPct(rAct.relativeTotal, "Anteil Raidzeit", RPB_ACTIVITY_HOW));
            const spells = spellTiles([...(rAct.singleTargetCasts || []), ...(rAct.aoeCasts || [])]);
            if (spells.length) rows += `<div class="kv stack">${iconRow(spells)}</div>`;
        }
        if (use) {
            const tiles = [
                ...(use.classCooldowns || []).map((c) => iconTile({ icon: c.icon, name: c.name, spellId: c.spellId, label: c.label, count: c.total, note: c.possibleUses ? `${c.total} von ~${c.possibleUses} möglichen` : "", tone: c.possibleUses && c.total < c.possibleUses / 2 ? "warn" : "good" })),
                ...(use.trinketsAndRacials || []).map((t) => iconTile({ icon: t.icon, name: t.name, spellId: t.spellId, label: t.label, count: t.total })),
                ...[...(use.engineering || []), ...(use.absorbs || [])].map((t) => iconTile({ icon: t.icon, name: t.name, spellId: t.spellId, label: t.label, count: t.total })),
            ];
            if (tiles.length) rows += `<div class="kv stack"><span class="kicker">Cooldowns &amp; Schmuckstücke</span>${iconRow(tiles)}</div>`;
        }
        const down = rAct ? [...(rAct.singleTargetCasts || []), ...(rAct.aoeCasts || [])].filter((r) => r.mostlyLowerRank).length : 0;
        boxes.push(infoBox("inv_misc_book_11", "Zauber & Cooldowns", `${down ? badge(`${down} Rang-Warnung${down === 1 ? "" : "en"}`, "mid") : ""}${badge("RPB", "accent")}`, rows));
    }
    if (!boxes.length) return null;
    const dips = ctx.report.fightSeries && (ctx.report.fightSeries.players || []).find((x) => x && x.name === name);
    const count = act ? `${act.activeAvg} %` : h ? `${h.overhealPct} % Overheal` : cd && cd.usedPct !== null && cd.usedPct !== undefined ? `${cd.usedPct} %` : "";
    const tone = (act && act.activeAvg < 85) || (h && h.manaLowFights) ? (h && h.manaLowFights ? "bad" : "mid") : (cd && cd.usedPct !== null && cd.usedPct < 80) || (dips && dips.dipPct >= 25) ? "mid" : "ok";
    const headBadge = cd && cd.usedPct !== null && cd.usedPct !== undefined ? badge(`Cooldowns ${cd.usedPct} %`, cd.usedPct < 80 ? "mid" : "") : act ? badge(`${act.activeAvg} % aktiv`, act.activeAvg < 85 ? "mid" : "") : h ? badge(`Overheal ${h.overhealPct} %`, h.overhealPct >= 35 ? "mid" : "") : badge("RPB", "accent");
    return { count, tone, badge: headBadge, html: `<div class="cols3">${boxes.join("")}</div>` };
}

/** Fehler of one raider: mechanics, deaths with the boss and the killing blow, the RPB's avoidable damage, interrupts and sunders. */
function raiderErr(ctx, p) {
    const { report } = ctx;
    const name = p.name;
    const mech = ctx.mechByName.get(name);
    const dmg = ctx.rpbDmgByName.get(name);
    const kicks = ctx.rpbIntByName.get(name);
    const sunder = ctx.sunderByName.get(name);
    const deaths = [];
    for (const f of ctx.fights) for (const d of f.deaths || []) if (d.name === name) deaths.push({ ...d, boss: f.boss });
    if (!mech && !dmg && !kicks && !sunder && !deaths.length) return null;
    const boxes = [];
    if (mech) {
        const rows = Object.values(mech.byMechanic || {}).sort((a, b) => b.hits - a.hits).map((m) => kv(m.icon, esc(m.label), `${badge(`${m.hits}×`, m.hits >= 3 ? "bad" : m.hits === 2 ? "mid" : "", "", true)}${m.amount ? `<span class="mono mute">${fmtK(m.amount)}</span>` : ""}`)).join("");
        boxes.push(infoBox("spell_fire_selfdestruct", "Mechaniken", badge(`${mech.hits} Treffer`, mech.hits >= 3 ? "bad" : mech.hits ? "mid" : "ok"), rows || kv("", "Keine vermeidbaren Treffer", "")));
    }
    // a version without avoidable-damage tables (Forever): the RPB counts trash deaths too
    const dmgAvoidable = !(report.rpb && report.rpb.damage && report.rpb.damage.abilities === null);
    const nDeaths = mech ? mech.deaths || 0 : !dmgAvoidable && dmg ? Math.max(deaths.length, dmg.deaths || 0) : deaths.length || (dmg ? dmg.deaths || 0 : 0);
    const avoidable = mech ? mech.avoidableDeaths || 0 : deaths.filter((d) => d.avoidable).length;
    if (deaths.length || mech) {
        const rows = deaths.map((d) => kv(d.abilityIcon || "ability_creature_cursed_05", `${esc(d.boss)} <span class="mono mute">${fmtTime(d.at)}</span>`, `${d.ability ? `<span class="mute">${esc(d.ability)}</span>` : ""}${d.avoidable ? badge("vermeidbar", "bad") : d.early ? badge("früh", "mid") : d.nearEnd ? badge("kurz vor dem Kill", "") : ""}`)).join("");
        boxes.push(infoBox("ability_creature_cursed_05", "Tode", badge(`${nDeaths}${avoidable ? ` · ${avoidable} vermeidbar` : ""}`, avoidable ? "bad" : nDeaths ? "mid" : "ok"), rows || kv("", "Nicht gestorben", badge("0", "ok", "", true))));
    }
    if (dmg || kicks || sunder) {
        let rows = "";
        if (dmg && !dmgAvoidable) {
            if (dmg.hostile) rows += kv("", "Schaden auf Spieler", `<span class="mono">${num(dmg.hostile)}</span>`);
            if (dmg.deathsTrash) rows += kv("ability_creature_cursed_05", "Tode im Trash", `<span class="mono">${esc(dmg.deathsTrash)}</span>`);
        } else if (dmg) {
            const abilities = (report.rpb.damage.abilities || []).map((a, i) => ({ a, v: dmg.perAbility[i] || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
            rows += abilities.map((x) => `<div class="kv"><span class="k">${abilityIcon(x.a)}<span data-tip="${esc(x.a.label)}" data-tip-sub="${esc((x.a.sources || []).join(", "))}">${esc(x.a.label)}</span></span><span class="mono">${num(x.v)}</span></div>`).join("");
            rows += kv("", "<b>Summe vermeidbar</b>", `<span class="mono">${num(dmg.avoidableTotal)}</span>`);
        }
        if (kicks) rows += kv("spell_frost_iceshock", "Unterbrechungen", `<span class="mono">${esc(kicks.count)}</span>${iconRow((kicks.spells || []).map((s) => iconTile({ icon: s.icon, spellId: s.spellId, label: s.name, count: s.count })))}`);
        if (sunder) rows += kv("ability_warrior_sunder", "Sunder Armor", `<span class="mono">${esc(sunder.total)}</span>${badge(`${sunder.below5} bei < 5 Stacks`, "")}`);
        if (rows) boxes.push(infoBox("spell_shadow_shadowwordpain", dmg && dmgAvoidable ? "Vermeidbarer Schaden" : "Weitere", badge("RPB", "accent"), rows));
    }
    return {
        count: plural(nDeaths, "Tod", "Tode"), tone: avoidable ? "bad" : nDeaths ? "mid" : "ok",
        badge: avoidable ? badge(`${avoidable} vermeidbare${avoidable === 1 ? "r Tod" : " Tode"}`, "bad") : nDeaths ? badge(plural(nDeaths, "Tod", "Tode"), "mid") : badge("keine Tode", "ok"),
        html: `<div class="cols3">${boxes.join("")}</div>`,
    };
}

/** A raider's gear issues as items for the finding, the dialog and the card head. */
function gearItemsFor(ctx, p) {
    const issues = (ctx.gearByName.get(p.name) || {}).issues || p.issues || [];
    return gearItemsOf(p, issues);
}

/** The items of a point, when it is the gear finding and the report knows them; otherwise "". */
function pointItemsHtml(ctx, p, it) {
    if (it.key !== "gear") return "";
    const list = gearItemsFor(ctx, p);
    return list.length ? itemRows(list) : "";
}

/**
 * The send dialog of one raider (SendeFenster, Entwurf E): the mapping and the
 * last send in the head; left the approved points with their items and the
 * text choice (KI / Regel / Eigener); right the DM as the raider gets it, with
 * the same title, greeting and the same 300 characters per point the bot sends.
 */
function sendDialog(ctx, p, i, items) {
    const { report } = ctx;
    const approved = items.filter((it) => it.approved === true);
    const open = items.filter((it) => it.approved === null).length;
    const sent = ctx.sent[p.name];
    const idx = (report.roster || []).findIndex((x) => x.name === p.name);
    const PRECEDENCE = "Der eigene Text geht vor dem KI-Text, der KI-Text vor dem Regeltext. Die Wahl wird im Report gespeichert.";
    const blocks = approved.map((it, j) => {
        const mode = it.custom ? "custom" : it.ai ? "ai" : "rule";
        const text = it.custom || it.ai || it.text || "";
        const segBtn = (m, label) => `<button type="button" class="seg-btn${mode === m ? " active" : ""}" data-txt="${m}">${label}</button>`;
        const itemsHtml = pointItemsHtml(ctx, p, it);
        return `<div class="send-item${j === 0 ? " on" : ""}" data-key="${esc(it.key)}" data-title="${esc(`${IMPACT_MARK[it.impact] || "•"} ${it.title}`)}" data-ai="${esc(it.ai || "")}" data-rule="${esc(it.text || "")}" data-custom="${esc(it.custom || "")}" data-mode="${mode}">
          <div class="send-item-head">${badge(IMPACT_LABEL[it.impact] || it.impact, IMPACT_TONE[it.impact] || "")}<b>${esc(it.title)}</b></div>
          ${itemsHtml ? `<div class="rec-items">${itemsHtml}</div>` : ""}
          <div class="send-choice"><span class="kicker">Welcher Text?</span><nav class="seg sm" data-tip="Welcher Text geht raus?" data-tip-sub="${esc(PRECEDENCE)}">${it.ai ? segBtn("ai", `${hicon("inv_scroll_03", "")}KI`) : ""}${segBtn("rule", "Regel")}${segBtn("custom", `${LINE.pencil}Eigener`)}</nav></div>
          <textarea class="send-text" rows="3" aria-label="${esc(`Text zu ${it.title}`)}"${mode === "custom" ? "" : " readonly"}>${esc(text)}</textarea>
        </div>`;
    }).join("");
    const preview = approved.map((it) => {
        const text = it.custom || it.ai || it.text || "";
        return `<div><b>${esc(`${IMPACT_MARK[it.impact] || "•"} ${it.title}`)}</b><br>${esc(text.length > DM_TEXT_MAX ? `${text.slice(0, DM_TEXT_MAX)} …` : text)}</div>`;
    }).join("");
    const link = `/r/${esc(report.id)}${idx >= 0 ? `/p/${idx}` : ""}`;
    const color = classColorOf(p.type) || "var(--text)";
    const date = report.date ? ` vom ${String(report.date).split(",")[0]}` : "";
    const openNote = open ? `<span class="badge mid" data-tip="${esc(open === 1 ? "Der noch offene Punkt wird nicht gesendet." : `Die ${open} noch offenen Punkte werden nicht gesendet.`)}">${open} offen · wird nicht gesendet</span>` : "";
    return `<dialog class="dlg send" id="send-${i}" data-report="${esc(report.id)}" data-player="${esc(p.name)}">
      <div class="dlg-head">${tile("inv_letter_15", "")}<div class="dlg-main"><div class="dlg-title">An <span class="cn" style="--cc:${esc(color)}">${esc(p.name)}</span> senden</div><div class="kicker">Discord-DM · ${plural(approved.length, "Punkt", "Punkte")} freigegeben</div></div><div class="badges send-state"><span class="badge map-badge">Zuordnung wird geprüft …</span>${sent ? badge(`gesendet ${formatGermanDateTime(sent.at)}`, "") : badge("noch nie gesendet", "")}${openNote}</div>${dlgClose()}</div>
      <div class="send-grid">
        <div class="send-items"><div class="kicker">Was rausgeht</div>${blocks || "<div class=\"rec-empty\">Noch nichts freigegeben.</div>"}</div>
        <div class="send-preview"><div class="kicker">So kommt es bei ${esc(p.name)} an</div><div class="dm"><div class="dm-head"><span class="crest">${ICONS.crest}</span><b>EventHelper</b>${badge("BOT", "accent")}</div><b>Deine Auswertung: ${esc(report.title || "Raid")}</b><span class="dm-hello">Hallo ${esc(p.name)}, hier sind die Punkte aus dem Log${esc(date)}, die die Raidleitung für dich freigegeben hat.</span><div class="dm-items">${preview}</div><a href="${link}" target="_blank" rel="noopener">Zu deiner Auswertung${LINE.external}</a></div>
        <span class="note">Item-Namen kommen als Text an, ohne Icons.</span></div>
      </div>
      <div class="dlg-foot"><span class="note send-out">Ein unveränderter Satz wird nie zweimal geschickt.</span><div class="btns"><button type="button" class="btn btn-ghost btn-sm" data-close>Abbrechen</button><button type="button" class="btn btn-ghost btn-sm" data-sendact="save">Nur speichern</button><button type="button" class="btn btn-go btn-sm" data-sendact="send"${approved.length ? "" : " disabled"}>${hicon("inv_letter_15", "")}Per Bot senden</button></div></div>
    </dialog>`;
}

// What makes a raider worth a talk rather than a note: an avoidable death,
// a long list of gear problems or several serious ones, little activity,
// running out of mana, hardly any consumables, long output dips.
const TALK_GEAR = 5;
const TALK_GEAR_HIGH = 3;
const TALK_ACTIVE = 80;

/**
 * What stands out about a raider, worst first: [{ tone, talk, html }]. `talk`
 * marks a finding that puts the raider into „Gespräch lohnt sich“. With
 * `raidWideBuffs` the missing-buff finding is left out: when nearly everyone
 * lacked a buff, that is the raid's matter, not this raider's.
 */
function raiderFindings(ctx, p, raidWideBuffs) {
    const name = p.name;
    const issues = ((ctx.gearByName.get(name) || {}).issues || p.issues || []);
    const cons = ctx.consByName.get(name);
    const buffs = ctx.buffsByName.get(name);
    const heal = ctx.healByName.get(name);
    const act = ctx.actByName.get(name);
    const cd = ctx.cdByName.get(name);
    const mech = ctx.mechByName.get(name);
    const recP = ctx.recByName.get(name);
    const items = recP ? (ctx.reviewer ? recP.items : recP.items.filter((x) => x.approved === true)) : [];
    const open = items.filter((x) => x.approved === null).length;
    const out = [];
    const add = (tone, talk, text, icon, tip, sub) => out.push({ tone, talk, html: `<span class="badge${tone ? ` ${tone}` : ""}"${tip ? ` data-tip="${esc(tip)}"` : ""}${sub ? ` data-tip-sub="${esc(sub)}"` : ""}>${hicon(icon, "")}${esc(text)}</span>` });
    if (mech && mech.avoidableDeaths) add("bad", true, `${mech.avoidableDeaths} vermeidbare${mech.avoidableDeaths === 1 ? "r Tod" : " Tode"}`, "ability_creature_cursed_05", "Tode durch eine Mechanik, der man ausweichen kann");
    if (issues.length) {
        // the items themselves instead of a shield: each icon has its own tooltip
        const high = issues.filter((x) => x.severity === "high").length;
        const tone = high ? "bad" : "mid";
        const minis = miniIcons(gearItemsOf(p, issues));
        out.push({ tone, talk: high >= TALK_GEAR_HIGH || issues.length >= TALK_GEAR,
            html: `<span class="badge ${tone}${minis ? " has-minis" : ""}" data-tip="Gear-Probleme: ${esc(gearChecks(ctx.report).short)}" data-tip-sub="Aus der Ausrüstung, die das Log beim Pull gesehen hat. Ein Icon zeigt, was am Item fehlt.">${minis || hicon("inv_shield_06", "")}${esc(plural(issues.length, "Gear-Problem", "Gear-Probleme"))}</span>` });
    }
    if (heal && heal.manaLowFights) add("bad", true, `${heal.manaLowFights}× unter 10 % Mana`, "inv_potion_137", "Kämpfe, in denen das Mana unter 10 % fiel");
    if (cons && cons.buffed < 90) add(cons.buffed < 50 ? "bad" : "mid", cons.buffed < 50, `Consumables ${cons.buffed} %`, "inv_alchemy_endlessflask_05", `Anteil der Boss-Kämpfe mit ${consumableWords(ctx.report.consumables).share}`, "Ab 90 % grün, unter 50 % rot.");
    if (buffs && buffs.missing && !raidWideBuffs) add(buffs.missing >= 2 ? "bad" : "mid", false, `Buff fehlte ${buffs.missing}×`, "spell_magic_greaterblessingofkings", "Kämpfe, in denen ein erwarteter Raid-Buff gar nicht auf dem Raider lag");
    if (heal && heal.overhealPct >= 35) add(heal.overhealPct >= 50 ? "bad" : "mid", false, `Overheal ${heal.overhealPct} %`, "spell_holy_flashheal", "Anteil der Heilung über volle Lebenspunkte", "Ab 35 % gelb, ab 50 % rot.");
    if (!heal && act && act.activeAvg < 85) add(act.activeAvg < TALK_ACTIVE ? "bad" : "mid", act.activeAvg < TALK_ACTIVE, `${act.activeAvg} % aktiv`, "inv_misc_pocketwatch_02", "Anteil der Kampfzeit mit laufenden Zaubern oder Angriffen", `Bis zum eigenen Tod. Unter 85 % gelb, unter ${TALK_ACTIVE} % rot.`);
    if (cd && cd.usedPct !== null && cd.usedPct !== undefined && cd.usedPct < 80) add("mid", false, `Cooldowns ${cd.usedPct} %`, "ability_rogue_preparation", "Genutzte Cooldowns gegen die möglichen");
    const dips = ctx.report.fightSeries && (ctx.report.fightSeries.players || []).find((x) => x && x.name === name);
    if (dips && Number.isFinite(dips.dipPct) && dips.dipPct >= 25) add(dips.dipPct >= 40 ? "bad" : "mid", dips.dipPct >= 40, `${dips.dipPct} % Einbrüche`, "spell_nature_bloodlust", `Anteil der Kampfzeit, in der ${dips.measure === "hps" ? "HPS" : "DPS"} unter der Hälfte des eigenen Schnitts lag`, `Bis zum eigenen Tod, über ${plural(dips.fights || 0, "Kampf", "Kämpfe")}. Ab 25 % gelb, ab 40 % rot.`);
    // the review state is no finding: neutral, after the findings
    if (open) out.push({ tone: "", talk: false, html: `<span class="badge pending" data-tip="Befunde, die noch niemand freigegeben oder verworfen hat"><span class="dot" aria-hidden="true"></span>${esc(plural(open, "Punkt zu prüfen", "Punkte zu prüfen"))}</span>` });
    if (!ctx.reviewer && items.length) add("accent", false, plural(items.length, "Empfehlung", "Empfehlungen"), "inv_misc_note_01", "Freigegebene Empfehlungen für diesen Raider");
    const rank = { bad: 0, mid: 1, accent: 2, "": 3 };
    return out.map((b, j) => ({ ...b, j })).sort((a, b) => (b.talk ? 1 : 0) - (a.talk ? 1 : 0) || rank[a.tone] - rank[b.tone] || a.j - b.j);
}

/** The group of a raider: "talk" (a finding worth a talk), "minor" (something yellow or red) or "fine". */
function needOf(findings) {
    if (findings.some((f) => f.talk)) return "talk";
    return findings.some((f) => f.tone === "bad" || f.tone === "mid") ? "minor" : "fine";
}

/** The two badges in a raider's row: the two worst findings, or one in `ok` when nothing stands out. */
function raiderBadges(ctx, p, findings) {
    if (findings.length) return findings.slice(0, 2).map((b) => b.html).join("");
    const act = ctx.actByName.get(p.name);
    const heal = ctx.healByName.get(p.name);
    const cons = ctx.consByName.get(p.name);
    if (act) return badge(`${act.activeAvg} % aktiv`, "ok", "inv_misc_pocketwatch_02");
    if (heal) return badge(`Overheal ${heal.overhealPct} %`, "ok", "spell_holy_flashheal");
    if (cons) return badge(`Consumables ${cons.buffed} %`, "ok", "inv_alchemy_endlessflask_05");
    return badge("Gear ok", "ok", "inv_shield_06");
}

/**
 * Whether missing buffs are the raid's matter: at least five raiders with
 * buff data and three in four of them lacked a buff at least once. Then the
 * raider rows leave it out and the view says it once, above the groups.
 */
function raidWideBuffGap(ctx) {
    const list = (ctx.report.raidBuffs && ctx.report.raidBuffs.players) || [];
    const lacking = list.filter((b) => (b.missing || 0) > 0).length;
    return list.length >= 5 && lacking * 4 >= list.length * 3 ? { lacking, of: list.length } : null;
}

/** One point of a raider as an open block; the gear finding shows its items ("2 Items vor dem nächsten Raid nachbessern"). */
function recPoint(ctx, p, it) {
    if (it.key !== "gear") return recBlock(it, p.name, ctx.reviewer);
    const list = gearItemsFor(ctx, p);
    if (!list.length) return recBlock(it, p.name, ctx.reviewer);
    const n = itemCount(list);
    return recBlock(it, p.name, ctx.reviewer, { itemsHtml: itemRows(list), sub: `${plural(n, "Item", "Items")} vor dem nächsten Raid nachbessern` });
}

/** "1 von 3 Punkten geprüft": how far the review of a raider's points is. */
function reviewProgress(decided, total) {
    return `${decided} von ${plural(total, "Punkt", "Punkten")} geprüft`;
}

/** The four sections of a raider (Empfehlungen · Vorbereitung · Leistung · Fehler), only those with data: [{ key, label, icon, count, tone, badge, html }] plus their dialogs. */
function raiderSections(ctx, p, i, items) {
    const name = p.name;
    const recP = ctx.recByName.get(name);
    const open = items.filter((x) => x.approved === null).length;
    const secs = [];
    if (recP && (items.length || ctx.reviewer)) {
        const approved = items.filter((x) => x.approved === true).length;
        const count = !ctx.reviewer ? String(items.length) : open ? `${open} offen` : approved ? `${approved} freigegeben` : String(items.length);
        secs.push({ key: "recs", label: "Empfehlungen", icon: "inv_misc_note_01", count, tone: open ? "mid" : "ok",
            html: items.length ? `<div class="rec-blocks">${items.map((it) => recPoint(ctx, p, it)).join("")}</div>` : "<div class=\"rlist\"><div class=\"rec-empty\">Nichts auszusetzen – weiter so.</div></div>" });
    }
    const prep = raiderPrep(ctx, p, i);
    secs.push({ key: "prep", label: "Vorbereitung", icon: "trade_alchemy", crumb: !ctx.ran || ctx.ran.has("raidBuffs") ? "Gear · Consumables · Buffs" : "Gear · Consumables", ...prep });
    const perf = raiderPerf(ctx, p);
    if (perf) secs.push({ key: "perf", label: "Leistung", icon: "spell_nature_bloodlust", crumb: ctx.healByName.get(name) ? "Heilung · Mana · Cooldowns" : "Aktivität · Cooldowns · Zauber", ...perf });
    const err = raiderErr(ctx, p);
    if (err) secs.push({ key: "err", label: "Fehler", icon: "spell_fire_selfdestruct", crumb: !ctx.ran || ctx.ran.has("mechanics") ? "Mechaniken · Tode · vermeidbarer Schaden" : "Tode · Interrupts · Sunder Armor", ...err });
    return { secs, dialogs: prep.dialogs };
}

/**
 * One raider card (Sicht Raider): class icon, name with class and role, the
 * two worst findings as badges; opened, the labelled links (Kampfverlauf,
 * Armory, Spielerseite), four sections behind buttons and for a reviewer the
 * footer with the phrasing job and the send dialog. The dialogs sit after
 * the card, so they open from a closed card too.
 */
function raiderCard(ctx, p, i, opts = {}) {
    const { report, reviewer } = ctx;
    const name = p.name;
    const color = classColorOf(p.type) || "var(--text)";
    const role = ctx.roleOf(name);
    const recP = ctx.recByName.get(name);
    const items = recP ? (reviewer ? recP.items : recP.items.filter((x) => x.approved === true)) : [];
    const open = items.filter((x) => x.approved === null).length;
    const approved = items.filter((x) => x.approved === true).length;
    const fights = playerFights(report.timeline, name);
    const { secs, dialogs } = raiderSections(ctx, p, i, items);

    let timelineDialog = "";
    if (fights.length) {
        const ns = `r${i}-`;
        timelineDialog = `<dialog class="dlg chart" id="dlg-rt-${i}">
          <div class="dlg-head"><img class="vcard-icon" src="${esc(classIconUrl(p.type))}" alt=""><div class="dlg-main"><div class="dlg-title">${hicon("inv_misc_pocketwatch_01", "")}Kampfverlauf · ${esc(name)}</div><div class="vcard-meta">${plural(fights.length, "Kampf", "Kämpfe")} · ${PX_PER_SEC} px pro Sekunde, seitlich scrollen</div></div>${dlgClose()}</div>
          <div class="dlg-body">${renderPlayerTimeline(report.timeline, name, ns)}</div>
          <div class="dlg-foot"><span class="note">Tode als senkrechte Striche in Klassenfarbe · Tabellenansicht unter jeder Grafik aufklappbar</span><div class="btns">${ctx.linkFor(name) ? `<a class="btn btn-ghost btn-sm" href="${esc(ctx.linkFor(name))}">Spielerseite${LINE.external}</a>` : ""}<button type="button" class="btn btn-ghost btn-sm" data-close>Schließen</button></div></div>
        </dialog>`;
    }
    const secId = (k) => `rc${i}-${k}`;
    const buttons = secs.map((s, j) => `<button type="button" class="sec${j === 0 ? " active" : ""}" data-show="${secId(s.key)}">${hicon(s.icon, "")}${esc(s.label)}${s.count !== "" ? `<span class="n${s.tone === "bad" ? " bad" : s.tone === "mid" ? " mid" : ""}">${esc(s.count)}</span>` : ""}</button>`).join("");
    const panels = secs.map((s, j) => `<div id="${secId(s.key)}" class="part"${j === 0 ? "" : " hidden"}>${s.html}</div>`).join("");

    let foot = "";
    let sendDlg = "";
    if (reviewer && recP) {
        const sent = ctx.sent[name];
        const decided = items.length - open;
        const pct = items.length ? Math.round((decided / items.length) * 100) : 0;
        const progress = items.length
            ? `<div class="rf-progress" data-total="${items.length}"><b class="rf-count">${esc(reviewProgress(decided, items.length))}</b><span class="rf-bar" aria-hidden="true"><i style="width:${pct}%"></i></span></div>`
            : "";
        foot = `<div class="raider-foot">${progress}<span class="note">Zuletzt gesendet: ${sent ? esc(formatGermanDateTime(sent.at)) : "nie"}</span><span class="rec-send-result" hidden></span><div class="btns"><button type="button" class="btn btn-run btn-sm" data-phrase="player" data-tip="Claude formuliert die Befunde dieses Raiders in Klartext" data-tip-sub="Deine Freigabe bleibt nötig; der Regeltext bleibt erhalten.">${hicon("inv_scroll_03", "")}KI-Formulierung</button><button type="button" class="btn btn-sm" data-dialog="send-${i}"${approved ? "" : " disabled"}>${hicon("inv_letter_15", "")}Vorschau &amp; senden</button></div></div>`;
        sendDlg = sendDialog(ctx, p, i, items);
    }
    const meta = [p.type, ROLE_LABEL[role], fights.length ? plural(fights.length, "Kampf", "Kämpfe") : ""].filter(Boolean).join(" · ");
    const href = ctx.linkFor(name);
    const links = [
        fights.length ? `<button type="button" class="btn btn-ghost btn-sm" data-dialog="dlg-rt-${i}" data-tip="${esc(`${plural(fights.length, "Kampf", "Kämpfe")} mit eigenen Zeilen`)}" data-tip-sub="DPS gegen den Raid-Schnitt, Aktivität, Cooldowns, Buffs, Tode.">${hicon("inv_misc_pocketwatch_01", "")}Kampfverlauf</button>` : "",
        armoryLink(name, "btn btn-ghost btn-sm"),
        href ? `<a class="btn btn-ghost btn-sm" href="${esc(href)}" data-tip="Spielerseite öffnen" data-tip-sub="Die freigegebenen Punkte zuerst, dann die Kämpfe je Boss.">Spielerseite${LINE.external}</a>` : "",
    ].filter(Boolean).join("");
    return `<details class="vcard raider-card" id="raider-${esc(name)}" data-name="${esc(name)}" data-role="${role}" data-open="${reviewer ? open : approved}" data-report="${esc(report.id)}" style="--cc:${esc(color)}"${opts.open ? " open" : ""}>
      <summary><img class="vcard-icon" src="${esc(classIconUrl(p.type))}" alt="${esc(p.type)}"><div class="vcard-main"><div class="vcard-title cn">${esc(name)}</div><div class="vcard-sub">${esc(meta)}</div></div><div class="vcard-chips">${raiderBadges(ctx, p, opts.findings || [])}</div>${expBtn()}</summary>
      <div class="vcard-body"><div class="secs-row"><nav class="secs">${buttons}</nav>${links ? `<div class="raider-links">${links}</div>` : ""}</div>${panels}${foot}</div>
    </details>${timelineDialog}${dialogs}${sendDlg}`;
}

const NEED_GROUPS = [
    { key: "talk", tone: "bad", label: "Gespräch lohnt sich", hint: "vermeidbare Tode, viele Gear-Probleme, wenig aktiv oder ohne Mana", gearOnly: "viele Gear-Probleme" },
    { key: "minor", tone: "mid", label: "Kleinigkeiten", hint: "ein, zwei gelbe Punkte, kein Gespräch nötig" },
    { key: "fine", tone: "ok", label: "Alles in Ordnung", hint: "nichts Auffälliges" },
];

/**
 * Sicht Raider: search, role filter with WoW icons, one icon button for all
 * cards, and the raiders in three groups by how much there is to talk about
 * (NEED_GROUPS), the worst first within a group. A buff gap that nearly every
 * raider shares is said once above the groups. `openName` opens that
 * raider's card.
 */
function renderRaiderView(ctx, openName) {
    const roster = ctx.report.roster || [];
    if (!roster.length) return "<div class=\"empty\">Keine Raider gefunden.</div>";
    const withOpen = roster.filter((p) => {
        const r = ctx.recByName.get(p.name);
        return r && r.items.some((it) => (ctx.reviewer ? it.approved === null : it.approved === true));
    }).length;
    const buffGap = raidWideBuffGap(ctx);
    const rows = roster.map((p, i) => {
        const findings = raiderFindings(ctx, p, !!buffGap);
        const weight = findings.filter((f) => f.talk).length * 10 + findings.filter((f) => f.tone === "bad").length * 2 + findings.filter((f) => f.tone === "mid").length;
        return { p, i, findings, need: needOf(findings), weight };
    });
    // a version whose log check measures neither avoidable deaths nor activity (#747, Forever)
    const gearOnly = ctx.ran && !ctx.ran.has("mechanics");
    const groups = NEED_GROUPS.map((g) => {
        const members = rows.filter((r) => r.need === g.key).sort((a, b) => b.weight - a.weight || a.i - b.i);
        if (!members.length) return "";
        const cards = members.map((r) => raiderCard(ctx, r.p, r.i, { open: openName === r.p.name, findings: r.findings })).join("");
        return `<section class="raider-group" data-group="${g.key}"><div class="rg-head"><span class="dot ${g.tone}"></span><b>${esc(g.label)}</b>${badge(plural(members.length, "Raider", "Raider"), "", "", true)}<span class="mute">${esc(gearOnly && g.gearOnly || g.hint)}</span></div>${cards}</section>`;
    }).join("");
    const note = buffGap
        ? `<div class="raid-note">${hicon("spell_magic_greaterblessingofkings", "")}<span><b>Buffs fehlten bei ${buffGap.lacking} von ${buffGap.of} Raidern</b> – das ist ein Raid-Thema und steht deshalb nicht bei jedem Einzelnen.</span><a class="btn btn-ghost btn-sm" href="#raid">Raid-Buffs ansehen</a></div>`
        : "";
    const cards = `${note}${groups}`;
    const btn = (key, label, icon, extra, active) => `<button type="button" class="seg-btn${active ? " active" : ""}" data-rolefilter="${key}">${icon ? hicon(icon, "") : ""}${label}${extra || ""}</button>`;
    return `<div class="view-bar"><div class="raider-tools"><label class="field">${LINE.search}<input type="search" id="raiderSearch" placeholder="Raider suchen…" aria-label="Raider suchen"></label><nav class="seg sm">${btn("all", "Alle", "", "", true)}${btn("tank", "Tank", "inv_shield_06")}${btn("healer", "Heiler", "spell_holy_flashheal")}${btn("dps", "DPS", "ability_dualwield")}${btn("open", ctx.reviewer ? "Offen" : "Empfehlungen", "inv_misc_note_01", ` <span class="n${withOpen ? " mid" : ""}">${withOpen}</span>`)}</nav></div>${ibtn(LINE.expandAll, "Alle auf- oder zuklappen", "Betrifft die Karten, die Suche und Filter gerade zeigen.", "data-cards=\"toggle\"")}</div>
    ${cards}<div class="raider-empty" id="raiderEmpty" hidden>Kein Raider passt zu Suche und Filter.</div>`;
}

// one equipment slot in the paperdoll (side = "left"/"right"/"bottom" controls alignment)
function paperdollSlot(it, side) {
    if (!it) return `<div class="slot empty-slot slot-${side}"><div class="slot-ph"></div></div>`;
    const q = QUALITY_COLOR[it.quality] !== undefined ? QUALITY_COLOR[it.quality] : "#2c313b";
    const href = wowheadItemUrl(it);
    // No Wowhead path for the report's version (#542): the item stays, the link goes.
    const tag = href ? "a" : "span";
    const link = href ? ` href="${href}" target="_blank" rel="noopener"` : "";
    const img = `<img src="${esc(iconUrl(it.icon))}" loading="lazy" alt="">`;
    // enchant badge + status line (value comes from the Wowhead tooltip, not WCL)
    const enchant = it.enchant || {};
    let badge = "";
    let ench = "";
    if (enchant.status === "missing") {
        badge = `<span class="slot-badge b-miss" data-tip="keine Verzauberung">${LINE.close}</span>`;
        ench = "<div class=\"slot-ench miss\">keine Verzauberung</div>";
    } else if (enchant.status === "bad") {
        badge = `<span class="slot-badge b-bad" data-tip="${esc(enchant.reason || "suboptimale Verzauberung")}">!</span>`;
        ench = `<div class="slot-ench bad">suboptimale Verzauberung${enchant.reason ? ` · ${esc(enchant.reason)}` : ""}</div>`;
    } else if (enchant.status === "ok") {
        badge = `<span class="slot-badge b-ok" data-tip="verzaubert" data-tip-sub="Details im Tooltip des Gegenstands">${LINE.check}</span>`;
        ench = "<div class=\"slot-ench ok\">verzaubert</div>";
    }
    // real gem icons + empty sockets
    let gems = (it.gems || []).map((g) => {
        const gemUrl = wowheadItemLink(g.id);
        const cls = `class="gemicon ${g.bad ? "gem-bad" : ""}"`;
        const tip = `data-tip="${g.bad ? "suboptimaler Edelstein" : "Edelstein"}"`;
        const img = `<img src="${esc(iconUrl(g.icon))}" alt="">`;
        return gemUrl ? `<a ${cls} href="${esc(gemUrl)}" target="_blank" rel="noopener" ${tip}>${img}</a>` : `<span ${cls} ${tip}>${img}</span>`;
    }).join("");
    for (let i = 0; i < (it.emptySockets || 0); i++) gems += "<span class=\"gemicon gem-empty\" data-tip=\"leerer Sockel\"></span>";
    const gemsRow = gems ? `<div class="slot-gems">${gems}</div>` : "";
    return `<div class="slot slot-${side}">
      <${tag} class="slot-icon" style="border-color:${q}"${link} data-tip="${esc(it.itemName)}">${img}${badge}</${tag}>
      <div class="slot-info">
        <${tag} class="slot-name" style="color:${q}"${link}>${esc(it.itemName)}</${tag}>
        ${ench}
        ${gemsRow}
      </div>
    </div>`;
}

module.exports = {
    sendDialog, raiderSections, renderRaiderView,
};
