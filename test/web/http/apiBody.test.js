const { EventEmitter } = require("events");
const { readJsonBody, readRawBody } = require("../../../src/web/http/apiBody");
const { jsonRequest } = require("../../helpers/http");

function fakeReq() {
    return new EventEmitter();
}

describe("web/http/apiBody readJsonBody", () => {
    it("parses a valid JSON body", async () => {
        const req = jsonRequest("POST", "/", { name: "kara-signup", type: "text" });
        expect(await readJsonBody(req)).toEqual({ name: "kara-signup", type: "text" });
    });

    it("resolves {} for an empty body", async () => {
        expect(await readJsonBody(jsonRequest("POST"))).toEqual({});
    });

    it("resolves {} for invalid JSON instead of throwing", async () => {
        const req = fakeReq();
        const p = readJsonBody(req);
        req.emit("data", "{not json");
        req.emit("end");
        expect(await p).toEqual({});
    });

    it("resolves {} and stops reading a body over 1MB", async () => {
        const req = fakeReq();
        req.destroy = jest.fn();
        const p = readJsonBody(req);
        req.emit("data", "a".repeat(1_000_001));
        req.emit("end");
        expect(await p).toEqual({});
        expect(req.destroy).toHaveBeenCalled();
    });

    it("resolves {} on a stream error", async () => {
        const req = fakeReq();
        const p = readJsonBody(req);
        req.emit("error", new Error("boom"));
        expect(await p).toEqual({});
    });
});

describe("web/http/apiBody readRawBody", () => {
    it("collects the chunks into one Buffer", async () => {
        const req = fakeReq();
        req.headers = {};
        const p = readRawBody(req, 100);
        req.emit("data", Buffer.from("ab"));
        req.emit("data", Buffer.from("cd"));
        req.emit("end");
        expect((await p).toString()).toBe("abcd");
    });

    it("resolves null and cuts the connection when the body grows past the limit", async () => {
        const req = fakeReq();
        req.headers = {};
        req.destroy = jest.fn();
        const p = readRawBody(req, 3);
        req.emit("data", Buffer.from("abcd"));
        req.emit("end");
        expect(await p).toBeNull();
        expect(req.destroy).toHaveBeenCalled();
    });

    it("refuses a declared length over the limit without reading anything", async () => {
        const req = fakeReq();
        req.headers = { "content-length": "999" };
        req.destroy = jest.fn();
        expect(await readRawBody(req, 10)).toBeNull();
        expect(req.destroy).toHaveBeenCalled();
    });

    it("with drain: keeps reading an oversized body without buffering it, so a 413 can still go out", async () => {
        const req = fakeReq();
        req.headers = { "content-length": "8" };
        req.destroy = jest.fn();
        const p = readRawBody(req, 3, { drain: 10 });
        req.emit("data", Buffer.from("abcd"));
        req.emit("data", Buffer.from("efgh"));
        req.emit("end");
        expect(await p).toBeNull();
        expect(req.destroy).not.toHaveBeenCalled();
    });

    it("with drain: cuts the connection once the body passes the drain limit", async () => {
        const req = fakeReq();
        req.headers = {};
        req.destroy = jest.fn();
        const p = readRawBody(req, 3, { drain: 6 });
        req.emit("data", Buffer.from("abcd"));
        expect(req.destroy).not.toHaveBeenCalled();
        req.emit("data", Buffer.from("efgh"));
        expect(req.destroy).toHaveBeenCalledTimes(1);
        req.emit("close");
        expect(await p).toBeNull();
    });

    it("with drain: refuses a declared length over the drain limit at once", async () => {
        const req = fakeReq();
        req.headers = { "content-length": "999" };
        req.destroy = jest.fn();
        expect(await readRawBody(req, 3, { drain: 10 })).toBeNull();
        expect(req.destroy).toHaveBeenCalled();
    });

    it("with drain: a body within the limit is read as usual", async () => {
        const req = fakeReq();
        req.headers = {};
        const p = readRawBody(req, 10, { drain: 20 });
        req.emit("data", Buffer.from("abc"));
        req.emit("end");
        expect((await p).toString()).toBe("abc");
    });

    it("resolves an empty Buffer for an empty body", async () => {
        const req = fakeReq();
        req.headers = {};
        const p = readRawBody(req, 10);
        req.emit("end");
        expect((await p).length).toBe(0);
    });
});
