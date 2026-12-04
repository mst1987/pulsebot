import { Fragment } from "react";
import { useT } from "../../../i18n";
import { classColorProps } from "../../../components/character/ClassSpec";
import WowIcon from "../../../components/ui/icons/WowIcon";
import { shownCharacterName } from "../../../lib/signups/characterName";
import { missingFirst, type BuffCover, type BuffSource } from "../../../lib/signups/setupBuffs";

// The buffs and boss debuffs of a setup: as a row of icons in the summary line
// (there = in colour, missing = grey with a frame, always in the same place) and
// as a list with the names in "Details". What is there and who brings it:
// lib/signups/setupBuffs.ts.

/** Names shown before "+2": of those who bring it, of those who only signed up (the line says "fehlt" as well). */
const MAX_BY = 2;
const MAX_WAITING = 1;

/** One kind of buff as icons, "Raid-Buffs 8/11" in front. `calm`: nobody has to bring all of these, a gap is no warning. */
export function BuffIcons({ title, tip, list, calm = false, shortNames }: {
    title: string; tip: string; list: BuffCover[]; calm?: boolean; shortNames?: boolean;
}) {
    const t = useT();
    if (!list.length) return null;
    const there = list.filter((b) => b.present).length;
    const names = (people: BuffSource[]) => people.map((p) => shownCharacterName(p.character, shortNames)).join(", ");
    const tone = there === list.length ? "ok" : list.some((b) => b.required && !b.present) ? "bad" : calm ? "calm" : "mid";
    return (
        <div className={`se-cover se-cover-${tone}`}>
            <span className="se-cover-title" data-tip={title} data-tip-sub={tip}>{title} <b>{there}/{list.length}</b></span>
            <ul className="se-cover-icons" aria-label={title}>
                {list.map((b) => {
                    // missing although somebody has it: they are busy with the other totem
                    const from = t(b.by.length > 0 ? "setup.buffs.oneMore" : "setup.buffs.from", { list: b.from.join(", ") });
                    const sub = b.present
                        ? t("setup.buffs.by", { list: names(b.by) })
                        : [from, b.waiting.length ? t("setup.buffs.waiting", { list: names(b.waiting) }) : ""].filter(Boolean).join("\n");
                    const label = b.present ? b.name : t("setup.buffs.missingName", { name: b.name });
                    return (
                        <li key={b.key} className={`se-cover-icon${b.present ? "" : " se-miss"}${b.required ? " se-req" : ""}`} aria-label={`${label}. ${sub}`} data-tip={label} data-tip-sub={sub}>
                            <WowIcon name={b.icon} size={24} />
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function Names({ people, max, shortNames }: { people: BuffSource[]; max: number; shortNames?: boolean }) {
    const more = people.length - max;
    return (
        <>
            {people.slice(0, max).map((p, i) => {
                const color = classColorProps(p.classColor);
                return (
                    <Fragment key={p.userId}>
                        {i > 0 && ", "}
                        <span className={`se-blist-name ${color.className || ""}`} style={color.style}>{shownCharacterName(p.character, shortNames)}</span>
                    </Fragment>
                );
            })}
            {more > 0 && <span data-tip={people.slice(max).map((p) => p.character).join(", ")}> +{more}</span>}
        </>
    );
}

/** The same as a list: icon, name, who brings it — what is missing comes first and says who could. */
export function BuffList({ title, tip, list, calm = false, shortNames }: {
    title: string; tip: string; list: BuffCover[]; calm?: boolean; shortNames?: boolean;
}) {
    const t = useT();
    if (!list.length) return null;
    const there = list.filter((b) => b.present).length;
    return (
        <section className={`se-blist${calm ? " se-blist-calm" : ""}`} aria-label={title}>
            <h3 className="se-blist-head" data-tip={title} data-tip-sub={tip}>{title} <b>{there}/{list.length}</b></h3>
            <ul>
                {missingFirst(list).map((b) => (
                    <li key={b.key} className={b.present ? "" : "se-miss"}>
                        <WowIcon name={b.icon} size={22} />
                        <span className="se-blist-buff" data-tip={b.name} data-tip-sub={t("setup.buffs.from", { list: b.from.join(", ") })}>
                            {b.name}{b.required && <small> {t("setup.buffs.required")}</small>}
                        </span>
                        <span className="se-blist-who">
                            {b.present && <Names people={b.by} max={MAX_BY} shortNames={shortNames} />}
                            {!b.present && (
                                <>
                                    <b className="se-blist-miss">{t("setup.buffs.missing")}</b>
                                    {" · "}
                                    {b.waiting.length > 0
                                        ? <>{t("setup.buffs.signed")} <Names people={b.waiting} max={MAX_WAITING} shortNames={shortNames} /></>
                                        : b.by.length > 0 ? t("setup.buffs.oneMore", { list: b.from.join(", ") }) : b.from.join(", ")}
                                </>
                            )}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
