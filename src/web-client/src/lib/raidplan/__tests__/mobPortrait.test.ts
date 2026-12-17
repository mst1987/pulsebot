// A mob's portrait key (mob:<NPC id>) on the client: its picture, its map icon and how it is told from a boss icon.
import { describe, expect, it } from "vitest";
import * as raidplan from "..";
import * as assign from "../assign/assign";

describe("mob portrait keys", () => {
    it("portraitUrl maps boss:N to the boss image and mob:N to the portrait, anything else to nothing", () => {
        expect(raidplan.portraitUrl("boss:601")).toBe("/bosses/601.jpg");
        expect(raidplan.portraitUrl("mob:22949")).toBe("/mobs/22949.png");
        for (const bad of ["", "wow:spell_fire_fireball", "mob:", "mob:abc", "mob:123456789", "mob:-1", "enemy", "spell_fire_fireball"]) expect(raidplan.portraitUrl(bad)).toBe("");
    });
    it("a mob's icon becomes a map icon of the same picture, a spell icon a wow: icon, none the enemy symbol", () => {
        expect(assign.mobIconKey("mob:22949")).toBe("mob:22949");
        expect(assign.mobIconKey("boss:601")).toBe("boss:601");
        expect(assign.mobIconKey("spell_fire_fireball")).toBe("wow:spell_fire_fireball");
        expect(assign.mobIconKey("")).toBe("enemy");
    });
    it("a portrait is an image icon like a boss icon: it can face, and it is not a wow icon", () => {
        expect(raidplan.iconKeyType("mob:22949")).toBe("boss");
        expect(raidplan.canFace("mob:22949")).toBe(true);
        expect(raidplan.iconKeyType("wow:spell_fire_fireball")).toBe("wow");
    });
    it("an NPC id has at most eight digits, the same limit as the server", () => {
        expect(raidplan.iconKeyType("mob:12345678")).toBe("boss");
        expect(raidplan.iconKeyType("mob:123456789")).toBe("");
        expect(raidplan.iconKeyType("mob:")).toBe("");
    });
    it("only names a portrait the client ships (public/mobs, public/bosses): no request that ends in a 404", () => {
        expect(raidplan.portraitUrl("mob:249823")).toBe("");
        expect(raidplan.portraitUrl("mob:12345678")).toBe("");
        expect(raidplan.portraitUrl("boss:999999")).toBe("");
        expect(raidplan.portraitUrl("boss:251084")).toBe("/bosses/251084.jpg");
    });
});
