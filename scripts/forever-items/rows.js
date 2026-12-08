// Decoders of hotfix rows (scripts/forever-items/adb.js): fields in WoWDBDefs order for build 1.60.1.71309
// (layouts ItemSparse 6FCC3191, Item 9A2A4834), non-inline ids left out, strings inline and NUL-terminated,
// arrays written out, no padding. Only the fields the generator uses are kept.

class Reader {
    constructor(buffer) {
        this.b = buffer;
        this.o = 0;
    }
    i32() { const v = this.b.readInt32LE(this.o); this.o += 4; return v; }
    u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
    f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
    i16() { const v = this.b.readInt16LE(this.o); this.o += 2; return v; }
    u16() { const v = this.b.readUInt16LE(this.o); this.o += 2; return v; }
    i8() { const v = this.b.readInt8(this.o); this.o += 1; return v; }
    u8() { const v = this.b[this.o]; this.o += 1; return v; }
    skip(bytes) { this.o += bytes; }
    str() {
        let end = this.o;
        while (end < this.b.length && this.b[end] !== 0) end++;
        const s = this.b.toString("utf8", this.o, end);
        this.o = end + 1;
        return s;
    }
    arr(n, read) { return Array.from({ length: n }, () => read.call(this)); }
}

/** ItemSparse: 5 strings, then 302 fixed bytes. Throws when the row is not used up exactly (layout changed). */
function decodeSparse(buffer) {
    const r = new Reader(buffer);
    const x = {};
    r.str(); r.str(); r.str(); r.str(); // Description, Display3, Display2, Display1
    x.Name = r.str();
    r.skip(4); // ExpansionID
    x.DmgVariance = r.f32();
    r.skip(4 * 7); // LimitCategory, DurationInInventory, QualityModifier, BagFamily, StartQuestID, LanguageID, ItemRange
    r.skip(4 * 10); // StatPercentageOfSocket
    x.StatPercentEditor = r.arr(10, r.i32);
    x.StatModifier_bonusStat = r.arr(10, r.i32);
    r.skip(4 * 4); // Stackable, MaxCount, MinReputation, RequiredAbility
    r.skip(4 * 2); // AllowableRace
    r.skip(4 * 5); // SellPrice, BuyPrice, VendorStackCount, PriceVariance, PriceRandomValue
    x.Flags = r.arr(5, r.i32);
    r.skip(4 * 7); // OppositeFactionItemID ... ItemSquishEraID
    r.skip(2 * 9); // ItemNameDescriptionID ... ZoneBound[2]
    x.ItemSet = r.u16();
    r.skip(2 * 2); // LockID, PageID
    x.ItemDelay = r.u16();
    r.skip(2 * 3); // MinFactionID, RequiredSkillRank, RequiredSkill
    x.ItemLevel = r.u16();
    x.AllowableClass = r.i16();
    r.skip(3 + 3 + 5 + 3); // ArtifactID..SpellWeightCategory, SocketType[3], SheatheType..DamageType, ContainerSlots..RequiredPVPRank
    x.RequiredLevel = r.i8();
    x.InventoryType = r.i8();
    x.OverallQualityID = r.i8();
    r.skip(1); // AmmunitionType
    if (r.o !== buffer.length) throw new Error(`ItemSparse-Zeile hat ${buffer.length - r.o} Byte Rest - Layout geändert.`);
    return x;
}

/** Item: 43 fixed bytes. */
function decodeItem(buffer) {
    if (buffer.length !== 43) throw new Error(`Item-Zeile hat ${buffer.length} statt 43 Byte - Layout geändert.`);
    return {
        ClassID: buffer.readInt32LE(0),
        SubclassID: buffer[4],
        InventoryType: buffer.readInt8(6),
        IconFileDataID: buffer.readInt32LE(13),
    };
}

const decodeItemEffect = (d) => ({ TriggerType: d[1], SpellID: d.readInt32LE(14) });
const decodeItemXItemEffect = (d) => ({ ItemEffectID: d.readInt32LE(0), ItemID: d.readInt32LE(4) });
const decodeItemModifiedAppearance = (d) => ({ ItemID: d.readInt32LE(4), ItemAppearanceModifierID: d.readInt32LE(8), ItemAppearanceID: d.readInt32LE(12) });
const decodeItemAppearance = (d) => ({ DefaultIconFileDataID: d.readInt32LE(5) });

/** The NUL-terminated strings of a row (SpellName: [name], Spell: [subtext, description, auraDescription]). */
function strings(buffer) {
    const out = [];
    let start = 0;
    for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] === 0) {
            out.push(buffer.toString("utf8", start, i));
            start = i + 1;
        }
    }
    return out;
}

/** SpellEffect (136 bytes): the fields spellText.js and effects.js read. */
function decodeSpellEffect(d, id) {
    return {
        id,
        aura: d.readInt16LE(0),
        difficulty: d.readInt16LE(2),
        index: d.readInt32LE(4),
        effect: d.readUInt32LE(8),
        period: d.readInt32LE(20),
        chain: d.readInt32LE(32),
        trigger: d.readInt32LE(56),
        base: d.readFloatLE(84),
        misc0: d.readInt32LE(96),
        misc1: d.readInt32LE(100),
        radius0: d.readUInt32LE(104),
        spellId: d.readInt32LE(132),
    };
}

/** SpellMisc (119 bytes): `{ spellId, durationIndex }` - the spell id is the last field. */
const decodeSpellMisc = (d) => ({ spellId: d.readInt32LE(d.length - 4), durationIndex: d.readUInt16LE(72) });

module.exports = {
    decodeSparse,
    decodeItem,
    decodeItemEffect,
    decodeItemXItemEffect,
    decodeItemModifiedAppearance,
    decodeItemAppearance,
    decodeSpellEffect,
    decodeSpellMisc,
    strings,
};
