// The stage's model sprites (components/raidplan/useRaidplanModels.ts): one shared request, an answer kept for the page,
// a failed fetch asked again after RETRY_MS instead of portraits until F5. The request is mocked; fake timers drive the wait.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../../../api/client";
import { RETRY_MS, resetRaidplanModels, useRaidplanModels } from "../useRaidplanModels";

vi.mock("../../../api/client", async (orig) => ({ ...(await orig<typeof import("../../../api/client")>()), get: vi.fn() }));

const MODELS = { models: [{ key: "boss-1", size: { width: 64, height: 96 } }] };
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
    vi.useFakeTimers();
    resetRaidplanModels();
    vi.mocked(client.get).mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe("useRaidplanModels", () => {
    it("asks once and shares the answer with every later board", async () => {
        vi.mocked(client.get).mockResolvedValue(MODELS);
        const a = renderHook(() => useRaidplanModels());
        await settle();
        expect(Object.keys(a.result.current)).toEqual(["boss-1"]);
        const b = renderHook(() => useRaidplanModels());
        expect(Object.keys(b.result.current)).toEqual(["boss-1"]);
        expect(client.get).toHaveBeenCalledTimes(1);
    });

    it("asks again after a failed fetch instead of keeping no models until reload", async () => {
        vi.mocked(client.get).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(MODELS);
        const r = renderHook(() => useRaidplanModels());
        await settle();
        expect(r.result.current).toEqual({});
        expect(client.get).toHaveBeenCalledTimes(1);
        await act(async () => { vi.advanceTimersByTime(RETRY_MS - 1); });
        expect(client.get).toHaveBeenCalledTimes(1);
        await act(async () => { vi.advanceTimersByTime(1); });
        await settle();
        expect(client.get).toHaveBeenCalledTimes(2);
        expect(Object.keys(r.result.current)).toEqual(["boss-1"]);
    });

    it("stops asking when the board is gone, and asks nothing when switched off", async () => {
        vi.mocked(client.get).mockRejectedValue(new Error("offline"));
        const r = renderHook(() => useRaidplanModels());
        await settle();
        r.unmount();
        await act(async () => { vi.advanceTimersByTime(RETRY_MS * 3); });
        expect(client.get).toHaveBeenCalledTimes(1);
        renderHook(() => useRaidplanModels(false));
        await settle();
        expect(client.get).toHaveBeenCalledTimes(1);
    });
});
