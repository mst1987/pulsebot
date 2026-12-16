// The view of the raid plan's map (docs/raidplan/stage3d.md): oblique by default in the editor and the read view, an own choice is kept in
// this browser - and only a real switch writes it (merely opening a board stores nothing).
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTilt } from "../useTilt";

afterEach(() => window.localStorage.clear());

describe("useTilt", () => {
    it("is oblique by default and stores nothing on its own", () => {
        const { result } = renderHook(() => useTilt("eh-rp-tilt-editor"));
        expect(result.current[0]).toBe("tilt");
        expect(window.localStorage.getItem("eh-rp-tilt-editor")).toBeNull();
    });

    it("keeps a saved own choice", () => {
        window.localStorage.setItem("eh-rp-tilt-read", "top");
        const { result } = renderHook(() => useTilt("eh-rp-tilt-read"));
        expect(result.current[0]).toBe("top");
    });

    it("writes the choice only on a real switch", () => {
        const { result } = renderHook(() => useTilt("eh-rp-tilt-editor"));
        act(() => result.current[1]("top"));
        expect(result.current[0]).toBe("top");
        expect(window.localStorage.getItem("eh-rp-tilt-editor")).toBe("top");
    });

    it("ignores a broken stored value", () => {
        window.localStorage.setItem("eh-rp-tilt-editor", "schief");
        const { result } = renderHook(() => useTilt("eh-rp-tilt-editor"));
        expect(result.current[0]).toBe("tilt");
    });
});
