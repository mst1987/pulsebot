// The tabs of "Systemstatus" (pages/system/SystemTabs.tsx), the verdict first. The open
// tab stands in the url (?tab=), so a task or a link can point at one; it is not
// remembered - the menu always opens the page on the verdict.

export const SYSTEM_TABS = ["overview", "requests", "server", "backup", "uploads"] as const;
export type SystemTab = (typeof SYSTEM_TABS)[number];

/** The tab named in the url; an unknown or missing name is the first one. */
export function tabOf(param: string | null): SystemTab {
    return SYSTEM_TABS.find((x) => x === param) ?? "overview";
}
