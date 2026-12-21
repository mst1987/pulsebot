import { useMemo, useState } from "react";
import { resolveCharacters, type ApiError, type AnnotatedCharacter, type Category } from "../../api";
import { usePersistedState } from "../../lib/ui/persistedState";
import { sortRows, type Dir } from "../../lib/ui/tableSort";
import { SortTh } from "../../components/ui/table/SortTh";
import { CharLootHover } from "./CharLootHover";
import { ClassSpecIcon, CharacterLink, CLASS_SOURCE_LABELS } from "../../components/character/ClassSpec";
import { SearchBox } from "../../components/loot/LootFilters";
import { useToast } from "../../components/shell/Jobs";
import { Button } from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import { useT } from "../../i18n";

type CharSortKey = "character" | "classSpec" | "count";

const CHAR_SORT_DEFAULTS: Record<CharSortKey, Dir> = { character: "asc", classSpec: "asc", count: "desc" };

// Everything the Charaktere view remembers between visits (see usePersistedState).
// The game version is not one of them: it is the menu's content switch (#563).
type CharView = { search: string; category: string; classSpec: string; sort: CharSortKey; dir: Dir };

const CHAR_VIEW_DEFAULT: CharView = { search: "", category: "", classSpec: "", sort: "count", dir: CHAR_SORT_DEFAULTS.count };

function charSortValue(c: AnnotatedCharacter, key: CharSortKey): string | number {
    switch (key) {
        case "character": return c.character.toLowerCase();
        case "classSpec": return `${c.className} ${c.spec}`.toLowerCase().trim();
        case "count": return c.count;
        default: return "";
    }
}

/** The class as its icon; class, spec and where they come from are the tooltip. */
function ClassCell({ char: c }: { char: AnnotatedCharacter }) {
    const t = useT();
    const label = [c.spec, c.className].filter(Boolean).join(" ");
    const source = CLASS_SOURCE_LABELS[c.source];
    if (!label) return <span className="hl-noclass" data-tip={t("raidDetail.classSpec.unknown")}>?<span className="sr-only"> {t("raidDetail.classSpec.unknown")}</span></span>;
    return (
        <span data-tip={label} data-tip-sub={source ? `${t("history.shared.colSource")}: ${source}` : undefined}>
            {c.iconUrl ? <><ClassSpecIcon iconUrl={c.iconUrl} /><span className="sr-only">{label}</span></> : label}
        </span>
    );
}

// One table per category (the head above names it), so a row says only what
// differs: the character and the loot. Another category it raids in is a "+1".
function CharTable({ chars, groupId = "", categoryNameById, sort, dir, onSort }: {
    chars: AnnotatedCharacter[];
    /** The category this table is for. */
    groupId?: string;
    categoryNameById: Map<string, string>;
    sort: CharSortKey;
    dir: Dir;
    onSort: (key: CharSortKey) => void;
}) {
    const t = useT();
    return (
        <table className="idx flush hl-chars">
            <thead>
                <tr>
                    <SortTh sortKey="classSpec" label={t("history.chars.colClassIcon")} sort={sort} dir={dir} onSort={onSort} tip={t("history.chars.colClass")} tipSub={t("history.chars.sourceSub")} />
                    <SortTh sortKey="character" label={t("history.chars.colCharacter")} sort={sort} dir={dir} onSort={onSort} />
                    <SortTh sortKey="count" label={t("history.shared.colItems")} sort={sort} dir={dir} onSort={onSort} tip={t("history.shared.colItems")} tipSub={t("history.chars.itemsSub")} />
                </tr>
            </thead>
            <tbody>
                {chars.map((c) => {
                    const others = c.categoryIds.filter((id) => id !== groupId).map((id) => categoryNameById.get(id) || id);
                    return (
                    <tr key={c.key}>
                        <td><ClassCell char={c} /></td>
                        <td className="hl-charname">
                            <CharacterLink character={c.character} classColor={c.classColor} />
                            {others.length > 0 && <Badge size="sm" tip={t("history.chars.alsoIn")} tipSub={others.join(", ")}>+{others.length}</Badge>}
                        </td>
                        <td className="small">
                            <CharLootHover
                                items={c.items || []}
                                count={c.count}
                                categoryNameById={categoryNameById}
                                showCategory={c.categoryIds.length > 1}
                                icons
                            />
                        </td>
                    </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

export function CharactersTab({ chars: allChars, categories, onChanged, version = "" }: {
    chars: AnnotatedCharacter[];
    categories: Category[];
    onChanged: (msg: string) => void;
    /** The menu's content version (#563): only characters of it; "" = every character. */
    version?: string;
}) {
    const t = useT();
    const [busy, setBusy] = useState(false);
    const toast = useToast();
    // Search, filters, grouping and sort live in localStorage, so they survive a
    // reload and switching away to another view (which unmounts this component).
    // Stored values are treated as untrusted: a sort key from an older build
    // falls back to the default instead of sorting by nothing.
    const [view, setView] = usePersistedState<CharView>("history-chars-view", CHAR_VIEW_DEFAULT);
    const search = view.search;
    const categoryFilter = view.category;
    const classFilter = view.classSpec;
    const sort: CharSortKey = CHAR_SORT_DEFAULTS[view.sort] ? view.sort : CHAR_VIEW_DEFAULT.sort;
    const dir: Dir = view.dir === "asc" ? "asc" : "desc";
    const patch = (p: Partial<CharView>) => setView((v) => ({ ...v, ...p }));
    // Per game version (#543): the one of the menu's content switch (#563).
    const chars = useMemo(
        () => (!version ? allChars : allChars.filter((c) => (c.versionIds || ["tbc"]).includes(version))),
        [allChars, version],
    );

    // The result has to be a toast: the old page-level flash line was rendered
    // far above the fold, so a finished lookup looked like nothing had happened.
    const resolve = async () => {
        setBusy(true);
        try {
            const r = await resolveCharacters();
            onChanged(r.message);
        } catch (err) {
            toast((err as ApiError).message, "err");
        } finally {
            setBusy(false);
        }
    };

    // Discord category names (e.g. "Montagsraid", "Pug") — the raid *type* a
    // character raids under, not the individual dated raid event.
    const categoryNameById = useMemo(() => {
        const m = new Map<string, string>();
        for (const c of categories) m.set(c.id, c.name);
        return m;
    }, [categories]);

    const categoryOptions = useMemo(() => {
        const ids = new Set<string>();
        for (const c of chars) for (const id of c.categoryIds) ids.add(id);
        return [...ids]
            .map((id) => ({ id, label: categoryNameById.get(id) || id }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }, [chars, categoryNameById]);

    const classOptions = useMemo(() => {
        const byKey = new Map<string, string>();
        for (const c of chars) {
            if (!c.className) continue;
            const key = `${c.className}||${c.spec}`;
            if (!byKey.has(key)) byKey.set(key, c.spec ? `${c.spec} ${c.className}` : c.className);
        }
        return [...byKey.entries()]
            .map(([value, label]) => ({ value, label }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }, [chars]);

    const onSort = (key: CharSortKey) => {
        if (key === sort) { patch({ dir: dir === "asc" ? "desc" : "asc" }); return; }
        patch({ sort: key, dir: CHAR_SORT_DEFAULTS[key] });
    };

    const missing = chars.filter((c) => !c.className || !c.spec).length;

    // The one action of the tab sits at the end of the filter line (no card
    // header repeating the tab's name above it).
    const resolveButton = chars.length > 0 && (
        <Button
            variant="run"
            icon="search"
            running={busy}
            data-tip={t("history.chars.resolve")}
            data-tip-sub={t("history.chars.resolveSub")}
            onClick={resolve}
        >
            {missing ? t("history.chars.resolveOpen", { count: missing }) : t("history.chars.resolve")}
        </Button>
    );

    if (!chars.length) return <div className="dash-card hl-card"><div className="empty">{t("history.chars.empty")}</div></div>;

    const searchLower = search.trim().toLowerCase();
    const filtered = chars.filter((c) => {
        if (searchLower && !c.character.toLowerCase().includes(searchLower)) return false;
        if (categoryFilter && !c.categoryIds.includes(categoryFilter)) return false;
        if (classFilter && `${c.className}||${c.spec}` !== classFilter) return false;
        return true;
    });

    const sorted = sortRows(filtered, (c) => charSortValue(c, sort), dir);

    // Group by raid category (Pug, Montagsraid, …), not by the individual dated
    // raid — a character raiding under several categories shows up in each, so
    // "nach Kategorie filtern" and "nach Kategorie gruppiert" are the same
    // mechanism: picking one just narrows the groups down to it.
    const groups = categoryOptions
        .filter((o) => !categoryFilter || o.id === categoryFilter)
        .map((o) => ({ ...o, chars: sorted.filter((c) => c.categoryIds.includes(o.id)) }))
        .filter((g) => g.chars.length);
    const ungrouped = sorted.filter((c) => !c.categoryIds.length);

    // A filter that outlives the visit needs a visible way back — otherwise a
    // search typed last week silently hides half the roster on the next one.
    const hasFilters = !!(search || categoryFilter || classFilter);

    return (
        <div className="dash-card hl-card">
            <div className="filter-bar hl-filters">
                {/* the module's own search field (icon, tokens, focus ring) —
                    the bare input this used to be was the one control on the
                    page still wearing the browser's own look */}
                <SearchBox id="chars-search" value={search} onChange={(s) => patch({ search: s })} placeholder={t("history.shared.charSearch")} />
                <select id="chars-category" className="hl-sel" aria-label={t("history.shared.category")} value={categoryFilter} onChange={(e) => patch({ category: e.target.value })}>
                    <option value="">{t("history.shared.allCategories")}</option>
                    {categoryOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                <select id="chars-class" className="hl-sel" aria-label={t("history.chars.colClass")} value={classFilter} onChange={(e) => patch({ classSpec: e.target.value })}>
                    <option value="">{t("history.chars.allClasses")}</option>
                    {classOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {hasFilters && (
                    <Button
                        variant="ghost"
                        data-tip={t("history.chars.resetFilters")}
                        data-tip-sub={t("history.chars.resetSub")}
                        onClick={() => patch({ search: "", category: "", classSpec: "" })}
                    >
                        {t("history.chars.resetFilters")}
                    </Button>
                )}
                <span className="hl-count">{resolveButton}</span>
            </div>
            {!sorted.length && <div className="empty">{t("history.chars.noneFound")}</div>}
            {groups.map((g) => (
                <div key={g.id}>
                    <div className="hl-linked-head">
                        <strong>{g.label}</strong>
                        <Badge count>{g.chars.length}</Badge>
                    </div>
                    <CharTable chars={g.chars} groupId={g.id} categoryNameById={categoryNameById} sort={sort} dir={dir} onSort={onSort} />
                </div>
            ))}
            {!!ungrouped.length && (
                <div>
                    <div className="hl-linked-head"><strong>{t("history.chars.noCategory")}</strong><Badge count>{ungrouped.length}</Badge></div>
                    <CharTable chars={ungrouped} categoryNameById={categoryNameById} sort={sort} dir={dir} onSort={onSort} />
                </div>
            )}
        </div>
    );
}
