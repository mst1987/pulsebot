import { useState, type KeyboardEvent, type ReactNode } from "react";
import type { BackupLight } from "../../api";
import { useT } from "../../i18n";
import { AlertIcon } from "../../components/ui/icons/icons";
import { SYSTEM_TABS, type SystemTab } from "../../lib/system/systemTabs";

// The tab row of "Systemstatus": one subject per tab (lib/system/systemTabs.ts), and
// the panel a tab shows.

export function SystemTabs({ current, backup, onSelect }: {
    current: SystemTab;
    /** The backup's light: yellow or red marks its tab, so trouble there shows on every tab. */
    backup?: BackupLight;
    onSelect: (tab: SystemTab) => void;
}) {
    const t = useT();
    const onKey = (e: KeyboardEvent<HTMLElement>) => {
        const at = SYSTEM_TABS.indexOf(current);
        const last = SYSTEM_TABS.length - 1;
        const next = e.key === "ArrowRight" ? (at === last ? 0 : at + 1)
            : e.key === "ArrowLeft" ? (at === 0 ? last : at - 1)
                : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
        if (next < 0) return;
        e.preventDefault();
        onSelect(SYSTEM_TABS[next]);
        document.getElementById(`sy-tab-${SYSTEM_TABS[next]}`)?.focus();
    };
    const alarm = backup === "warn" || backup === "bad" ? backup : null;
    return (
        <div className="subnav sy-subnav" role="tablist" aria-label={t("system.tabs.aria")}>
            {SYSTEM_TABS.map((id) => (
                <button
                    key={id} id={`sy-tab-${id}`} type="button" role="tab"
                    aria-selected={id === current} aria-controls={id === current ? `sy-panel-${id}` : undefined}
                    tabIndex={id === current ? 0 : -1}
                    className={`subnav-item${id === current ? " active" : ""}`}
                    data-tip={id === "backup" && alarm ? t(`system.backup.crumb.${alarm}`) : undefined}
                    onClick={() => onSelect(id)} onKeyDown={onKey}
                >
                    {t(`system.tabs.${id}`)}
                    {id === "backup" && alarm && (
                        <span className={`sy-tab-mark sy-${alarm}`} role="img" aria-label={t(`system.backup.crumb.${alarm}`)}><AlertIcon /></span>
                    )}
                </button>
            ))}
        </div>
    );
}

/**
 * What one tab (or one part of it) shows. Mounted on the first visit and then only
 * hidden: a running upload or backup keeps its progress while another tab is open.
 */
export function KeptPanel({ active, id, labelledBy, children }: { active: boolean; id?: string; labelledBy?: string; children: ReactNode }) {
    const [seen, setSeen] = useState(active);
    if (active && !seen) setSeen(true);
    if (!active && !seen) return null;
    return <div role={labelledBy ? "tabpanel" : undefined} id={id} aria-labelledby={labelledBy} hidden={!active}>{children}</div>;
}
