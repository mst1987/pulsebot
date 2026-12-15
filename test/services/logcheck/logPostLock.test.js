// logPostLock: one in-process lock per report, shared by the log intake and the
// guild fetch so a report never gets its buttons posted twice.
const { tryLock, unlock, isLocked } = require("../../../src/services/logcheck/logPostLock");

afterEach(() => {
    unlock("RPT1");
    unlock("RPT2");
});

describe("services/logcheck/logPostLock", () => {
    it("hands a report out once until it is released", () => {
        expect(tryLock("RPT1")).toBe(true);
        expect(isLocked("RPT1")).toBe(true);
        expect(tryLock("RPT1")).toBe(false);
        unlock("RPT1");
        expect(isLocked("RPT1")).toBe(false);
        expect(tryLock("RPT1")).toBe(true);
    });

    it("keeps reports apart and ignores surrounding blanks", () => {
        expect(tryLock("RPT1")).toBe(true);
        expect(tryLock("RPT2")).toBe(true);
        expect(tryLock(" RPT1 ")).toBe(false);
        unlock(" RPT2 ");
        expect(isLocked("RPT2")).toBe(false);
    });

    it("never locks an empty id", () => {
        expect(tryLock("")).toBe(false);
        expect(tryLock(null)).toBe(false);
        expect(tryLock(undefined)).toBe(false);
        expect(isLocked("")).toBe(false);
        expect(() => unlock(undefined)).not.toThrow();
    });
});
