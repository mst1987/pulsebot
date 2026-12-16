// The folder checks of the model upload mirror the server (raidplanModelStore.parseMeta, the size limits) and
// scripts/forever-models/upload.js filesOf.
import { describe, expect, it } from "vitest";
import { checkFolder, checkPicked, groupFolders, isModelKey, MAX_META_BYTES, MAX_PNG_BYTES, modelKind, parseMeta } from "../modelUpload";

const META = { v: 1, height: 3.5, dirs: 2, size: { width: 64, height: 128 }, foot: { x: 32, y: 120 } };

/** A picked file at `path` (as webkitRelativePath) with `text` as its content, or `size` zero bytes. */
function picked(path: string, content: string | number = 1): File {
    const body = typeof content === "string" ? content : new Uint8Array(content);
    const file = new File([body], path.split("/").pop() || path);
    Object.defineProperty(file, "webkitRelativePath", { value: path });
    // jsdom's File has no text()
    Object.defineProperty(file, "text", { value: () => Promise.resolve(typeof content === "string" ? content : "") });
    return file;
}

const set = (key: string, meta: object = META, root = "out") => [
    picked(`${root}/${key}/0.png`),
    picked(`${root}/${key}/meta.json`, JSON.stringify(meta)),
    picked(`${root}/${key}/1.png`),
];

describe("parseMeta", () => {
    it("takes a meta the server takes", () => {
        expect(parseMeta(JSON.stringify(META))).toMatchObject({ height: 3.5, dirs: 2 });
    });

    it("reads a meta saved with a byte order mark, as the server does", () => {
        expect(parseMeta(`\uFEFF${JSON.stringify(META)}`)).toMatchObject({ height: 3.5, dirs: 2 });
    });

    it.each([
        ["no JSON", "{"],
        ["an array", "[]"],
        ["no height", JSON.stringify({ ...META, height: 0 })],
        ["too many directions", JSON.stringify({ ...META, dirs: 9 })],
        ["a broken size", JSON.stringify({ ...META, size: { width: 1.5, height: 10 } })],
        ["the foot outside the picture", JSON.stringify({ ...META, foot: { x: 65, y: 10 } })],
    ])("refuses %s", (_label, text) => {
        expect(parseMeta(text)).toBeNull();
    });
});

describe("keys", () => {
    it("knows the three kinds and refuses other names", () => {
        expect(isModelKey("boss-17257")).toBe(true);
        expect(isModelKey("mob-0")).toBe(false);
        expect(isModelKey("out")).toBe(false);
        expect(modelKind("boss-1")).toBe("boss");
        expect(modelKind("mob-1")).toBe("mob");
        expect(modelKind("display-1")).toBe("display");
    });
});

describe("groupFolders", () => {
    it("groups model files by their folder, whether one folder or the one above was picked", () => {
        const groups = groupFolders([
            ...set("boss-1"),
            picked("boss-2/0.png"),
            picked("out/readme.txt", "x"),
            picked("out/0.png"),
            picked("loose.png"),
        ]);
        expect([...groups.keys()]).toEqual(["boss-1", "boss-2", "out"]);
        expect(groups.get("boss-1")).toHaveLength(3);
        // a loose 0.png in "out" counts for a folder "out", which the key check then refuses
        expect(groups.get("out")?.map((f) => f.name)).toEqual(["0.png"]);
    });
});

describe("checkFolder", () => {
    it("puts the PNGs first and meta.json last", async () => {
        const folder = await checkFolder("boss-1", set("boss-1"));
        expect(folder.problem).toBeNull();
        expect(folder.files.map((f) => f.name)).toEqual(["0.png", "1.png", "meta.json"]);
    });

    it("sends only the directions meta.json names", async () => {
        const folder = await checkFolder("mob-2", [...set("mob-2", { ...META, dirs: 1 })]);
        expect(folder.files.map((f) => f.name)).toEqual(["0.png", "meta.json"]);
    });

    it.each([
        ["a name no key", "out", set("out"), { code: "badKey" }],
        ["no meta.json", "boss-1", [picked("out/boss-1/0.png")], { code: "noMeta" }],
        ["a refused meta", "boss-1", set("boss-1", { ...META, dirs: 0 }), { code: "badMeta" }],
        ["a meta too large", "boss-1", [picked("out/boss-1/meta.json", MAX_META_BYTES + 1)], { code: "metaTooLarge" }],
        ["a missing direction", "boss-1", set("boss-1").filter((f) => f.name !== "1.png"), { code: "missing", file: "1.png" }],
        ["a PNG too large", "boss-1", [...set("boss-1").filter((f) => f.name !== "0.png"), picked("out/boss-1/0.png", MAX_PNG_BYTES + 1)], { code: "pngTooLarge", file: "0.png" }],
    ])("reports %s", async (_label, key, files, problem) => {
        const folder = await checkFolder(key, files);
        expect(folder.problem).toEqual(problem);
        expect(folder.files).toEqual([]);
    });
});

describe("checkPicked", () => {
    it("checks every folder, sorted by key", async () => {
        const folders = await checkPicked([...set("mob-5"), ...set("boss-9", { ...META, height: -1 })]);
        expect(folders.map((f) => [f.key, f.problem?.code ?? "ok"])).toEqual([["boss-9", "badMeta"], ["mob-5", "ok"]]);
    });
});
