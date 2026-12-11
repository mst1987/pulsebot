// scripts/forever-raidart/casc.js: the single parsers on synthetic buffers and openCasc on a made-up client folder.
const fs = require("fs");
const path = require("path");
const casc = require("../../../scripts/forever-raidart/casc");
const { encodingFile, rootFile, indexFile, plainBlte, writeClient, hex16 } = require("./fixtures");
const { tempStoreFile } = require("../../helpers/tempStore");

describe("parseBuildInfo / parseConfig", () => {
    it("reads one object per row with the names before '!'", () => {
        const rows = casc.parseBuildInfo("Branch!STRING:0|Product!STRING:0\r\n## seqn = 1\neu|wowf\nus|wow\n");
        expect(rows).toEqual([{ Branch: "eu", Product: "wowf" }, { Branch: "us", Product: "wow" }]);
    });

    it("splits config values at whitespace and skips comments", () => {
        expect(casc.parseConfig("# Build\nroot = aa\nencoding = bb  cc\n\n")).toEqual({ root: ["aa"], encoding: ["bb", "cc"] });
    });
});

describe("parseIndex", () => {
    it("splits archive and offset and keeps 9-byte keys", () => {
        const ekey = hex16(0xabc);
        const entries = casc.parseIndex(indexFile([{ ekey, archive: 3, offset: 1234, size: 99 }]));
        expect(entries).toEqual([{ key: ekey.slice(0, 18), archive: 3, offset: 1234, size: 99 }]);
    });

    it("rejects other versions and field sizes", () => {
        expect(() => casc.parseIndex(indexFile([], { version: 6 }))).toThrow("Version 6");
        const odd = indexFile([]);
        odd[14] = 16;
        expect(() => casc.parseIndex(odd)).toThrow("Feldgrößen");
    });
});

describe("parseEncoding", () => {
    it("maps content keys to encoding keys", () => {
        const map = casc.parseEncoding(encodingFile([[hex16(1), hex16(2)], [hex16(3), hex16(4)]]));
        expect([...map]).toEqual([[hex16(1), hex16(2)], [hex16(3), hex16(4)]]);
    });

    it("rejects a buffer without the EN head", () => {
        expect(() => casc.parseEncoding(Buffer.from("XX"))).toThrow("Kopf fehlt");
    });

    it("names a cut encoding file instead of reading past its end", () => {
        const whole = encodingFile([[hex16(1), hex16(2)]]);
        expect(() => casc.parseEncoding(whole.subarray(0, whole.length - 10))).toThrow("Encoding: Datei ist abgeschnitten");
    });
});

describe("parseRoot", () => {
    const blocks = [
        { locale: 0x2, content: 0x80, files: [[10, hex16(0xbad)]] }, // low violence: only a fallback
        { locale: 0x20, files: [[11, hex16(0xde)]] }, // deDE only: fallback
        { locale: 0x2, files: [[10, hex16(0x10)], [12, hex16(0x12)]] },
    ];

    it.each([1, 2])("prefers enUS rows without low violence (header version %i)", (version) => {
        const map = casc.parseRoot(rootFile(blocks, { version }));
        expect(map.get(10)).toBe(hex16(0x10));
        expect(map.get(11)).toBe(hex16(0xde));
        expect(map.get(12)).toBe(hex16(0x12));
    });

    it("rejects other formats and cut blocks", () => {
        expect(() => casc.parseRoot(Buffer.from("WXYZ0000"))).toThrow("MFST");
        const whole = rootFile([{ locale: 0x2, files: [[1, hex16(1)]] }]);
        expect(() => casc.parseRoot(whole.subarray(0, whole.length - 4))).toThrow("abgeschnitten");
    });
});

describe("openCasc", () => {
    it("reads files by FileDataID from the newest index and the data archive", () => {
        const dir = path.join(path.dirname(tempStoreFile("x")), "WoW");
        writeClient(dir, new Map([[100, plainBlte(Buffer.from("eins"))], [7, plainBlte(Buffer.from("zwei"))]]), { rootVersion: 2 });
        const log = jest.fn();
        const storage = casc.openCasc(dir, "wowf", { log });
        try {
            expect(storage.info.Version).toBe("1.60.1.71346");
            expect(storage.readFile(100).data.toString()).toBe("eins");
            expect(storage.readFile(7).data.toString()).toBe("zwei");
            expect(storage.readFile(8)).toBeNull();
            expect(storage.has(7)).toBe(true);
            expect(log).toHaveBeenCalledWith("Root: 2 FileDataIDs");
        } finally {
            storage.close();
        }
    });

    it("names a missing product", () => {
        const dir = path.join(path.dirname(tempStoreFile("x")), "WoW");
        writeClient(dir, new Map());
        expect(() => casc.openCasc(dir, "wow_classic")).toThrow("Produkt wow_classic fehlt");
    });

    /** Runs openCasc expecting `message`; returns whether every data.### it opened was closed again. */
    function failsAndCloses(dir, message) {
        const archiveFds = [];
        const realOpen = fs.openSync;
        const open = jest.spyOn(fs, "openSync").mockImplementation((file, ...rest) => {
            const fd = realOpen(file, ...rest);
            if (/data\.\d{3}$/.test(String(file))) archiveFds.push(fd);
            return fd;
        });
        const close = jest.spyOn(fs, "closeSync");
        try {
            expect(() => casc.openCasc(dir, "wowf")).toThrow(message);
            return archiveFds.length > 0 && archiveFds.every((fd) => close.mock.calls.some(([closed]) => closed === fd));
        } finally {
            open.mockRestore();
            close.mockRestore();
        }
    }

    it("names a root missing from the encoding and closes its handles", () => {
        const dir = path.join(path.dirname(tempStoreFile("x")), "WoW");
        const { buildKey } = writeClient(dir, new Map([[1, plainBlte(Buffer.from("x"))]]));
        const config = path.join(dir, "Data", "config", "ab", "cd", buildKey);
        fs.writeFileSync(config, fs.readFileSync(config, "utf8").replace(/root = \w+/, `root = ${hex16(0xdead)}`));
        expect(failsAndCloses(dir, `CASC: Root-Datei ${hex16(0xdead)} fehlt im Encoding`)).toBe(true);
    });

    it("names a short archive read and closes its handles", () => {
        const dir = path.join(path.dirname(tempStoreFile("x")), "WoW");
        writeClient(dir, new Map([[1, plainBlte(Buffer.from("x"))]]));
        const archive = path.join(dir, "Data", "data", "data.000");
        const data = fs.readFileSync(archive);
        fs.writeFileSync(archive, data.subarray(0, data.length - 5));
        expect(failsAndCloses(dir, "CASC: data.000 bei Offset")).toBe(true);
    });

    it("never opens client files for writing", () => {
        const dir = path.join(path.dirname(tempStoreFile("x")), "WoW");
        writeClient(dir, new Map([[1, plainBlte(Buffer.from("x"))]]));
        const open = jest.spyOn(fs, "openSync");
        const storage = casc.openCasc(dir, "wowf");
        storage.readFile(1);
        storage.close();
        expect(open.mock.calls.every(([, flags]) => flags === "r")).toBe(true);
        open.mockRestore();
    });
});
