// The Forever item upload (api/system/foreverItems.ts): the file goes gzip-packed, because the proxy
// in front of the server passes at most 1 MB and the file is several.
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getForeverItems, uploadForeverItems } from "../foreverItems";

beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { ok: true, count: 3 } }), { status: 200 })));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const sent = () => vi.mocked(fetch).mock.calls[0][1] as RequestInit;

describe("api/system/foreverItems.ts", () => {
    it("asks the status at /api/system/forever-items", async () => {
        await getForeverItems();
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/system/forever-items");
    });

    it("sends the file gzip-packed", async () => {
        const json = JSON.stringify({ format: 3, items: Array.from({ length: 200 }, (_, id) => ({ id, name: { en: "Same name" } })) });
        expect(await uploadForeverItems(json)).toEqual({ ok: true, count: 3 });
        const init = sent();
        expect(init.method).toBe("POST");
        expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/gzip");
        const body = Buffer.from(await (init.body as Blob).arrayBuffer());
        expect(body.length).toBeLessThan(json.length);
        expect(gunzipSync(body).toString("utf8")).toBe(json);
    });

    it("sends plain JSON where the browser cannot pack", async () => {
        vi.stubGlobal("CompressionStream", undefined);
        await uploadForeverItems("{\"items\":[]}");
        const init = sent();
        expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
        expect(init.body).toBe("{\"items\":[]}");
    });
});
