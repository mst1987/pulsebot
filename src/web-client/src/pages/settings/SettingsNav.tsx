import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Badge from "../../components/ui/Badge";
import type { NavBadge } from "../../components/ui/layout/SectionRail";

// The settings pages' own navigation (#1169, canvas variant A): a grouped text
// list left of the panel instead of the icon rail. Each group has a small
// heading (the server's name, "Discord", "Spiel" … ), each section is a plain
// text button with its count on the right; a thin line, then the link to the
// other settings page ("Bot & Verbund →" / "← Server-Einstellungen").
// Below 900 px the same markup is a compact block above the panel
// (styles/settings.css, ".snav").

export type SettingsNavItem = { id: string; label: string; badge?: NavBadge | null };
export type SettingsNavGroup = { group: string; items: SettingsNavItem[] };

export default function SettingsNav({ groups, active, onSelect, ariaLabel, cross }: {
    groups: SettingsNavGroup[];
    active: string;
    onSelect: (id: string) => void;
    ariaLabel: string;
    /** The other settings page, when the account may open it. */
    cross?: { href: string; label: string; back?: boolean } | null;
}) {
    return (
        <nav className="snav" aria-label={ariaLabel}>
            <div className="snav-list">
                {groups.map(({ group, items }) => (
                    <div className="snav-group" key={group}>
                        <div className="snav-head">{group}</div>
                        {items.map((item) => <NavButton key={item.id} item={item} on={item.id === active} onSelect={onSelect} />)}
                    </div>
                ))}
                {cross && (
                    <Link className="snav-cross" to={cross.href}>
                        {cross.back ? `← ${cross.label}` : `${cross.label} →`}
                    </Link>
                )}
            </div>
        </nav>
    );
}

function NavButton({ item, on, onSelect }: { item: SettingsNavItem; on: boolean; onSelect: (id: string) => void }) {
    const badge = item.badge && item.badge.count > 0 ? item.badge : null;
    let count: ReactNode = null;
    if (badge) count = <Badge count size="sm" tone={badge.tone} className="snav-badge">{badge.count}</Badge>;
    return (
        <button
            type="button"
            className={`snav-item${on ? " active" : ""}`}
            aria-current={on ? "true" : undefined}
            aria-label={badge?.tip ? `${item.label} · ${badge.tip}` : undefined}
            data-tip={badge?.tip}
            onClick={() => onSelect(item.id)}
        >
            <span className="snav-text">{item.label}</span>
            {count}
        </button>
    );
}

/** The navigation beside the page: the list in its own column, the page to its right. */
export function SettingsLayout({ nav, children }: { nav: ReactNode; children: ReactNode }) {
    return (
        <div className="snav-layout">
            {nav}
            <div className="snav-main">{children}</div>
        </div>
    );
}
