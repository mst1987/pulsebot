import { useState, type FormEvent } from "react";
import type { ApiError, CharacterEditInput, GameClass, ProfileCharacter } from "../../api";
import type { ArmoryCheck } from "../../api/events/setupGear";
import { classLabel } from "../../lib/wow/wowNames";
import { useT } from "../../i18n";
import { Button, Field, WowIcon } from "../ui";
import { ExternalIcon, SearchIcon } from "../ui/icons/icons";
import { classColorProps } from "./ClassSpec";

/**
 * "Über die Armory" of "Charakter bearbeiten": paste the link of the right
 * character (or type its name), see who that is, take it over. Nothing is saved
 * before the character found was looked at — a name alone can be somebody else's,
 * so another class than the profile's cannot be taken over here.
 * While the armory does not answer, the name can be taken over unchecked.
 */
export function ArmoryPick({ character, classes, busy, check, onSave }: {
    character: ProfileCharacter; classes: GameClass[]; busy: boolean;
    check: (q: string) => Promise<ArmoryCheck>;
    onSave: (input: CharacterEditInput) => void;
}) {
    const t = useT();
    const [q, setQ] = useState("");
    const [asking, setAsking] = useState(false);
    const [hit, setHit] = useState<{ q: string; found: ArmoryCheck } | null>(null);
    const [error, setError] = useState("");

    const ask = async (e: FormEvent) => {
        e.preventDefault();
        if (!q.trim() || asking) return;
        setAsking(true);
        setError("");
        setHit(null);
        try {
            setHit({ q, found: await check(q) });
        } catch (err) {
            setError((err as ApiError).message);
        }
        setAsking(false);
    };

    const found = hit?.found;
    const cls = found ? classes.find((c) => c.id === (found.className || character.className)) : undefined;
    const color = classColorProps(cls?.color);
    const otherClass = !!found?.className && found.className !== character.className;
    const sameRealm = !found?.realm || found.realm.toLowerCase() === (character.realm || "").toLowerCase();
    return (
        <div className="pf-form">
            <form onSubmit={(e) => void ask(e)}>
                <Field label={t("profile.edit.armoryField")} htmlFor="pf-armory-q" hint={error ? undefined : t("profile.edit.armoryHint")} error={error}>
                    <div className="pf-armory-ask">
                        <input id="pf-armory-q" value={q} autoComplete="off" autoFocus placeholder={t("profile.edit.armoryPlaceholder")}
                            onChange={(e) => { setQ(e.target.value); setHit(null); setError(""); }} />
                        <Button type="submit" variant="ghost" icon={<SearchIcon />} running={asking} disabled={!q.trim()}>{t("profile.edit.armoryAsk")}</Button>
                    </div>
                </Field>
            </form>
            <div className="pf-armory-hit" aria-live="polite">
                {found?.state === "not_found" && <p>{t("profile.edit.armoryNone", { name: found.name })}</p>}
                {(found?.state === "unavailable" || found?.state === "not_configured") && (
                    <>
                        <p>{t("profile.edit.armorySilent")}</p>
                        <Button variant="ghost" disabled={busy || (found.name === character.name && sameRealm)} onClick={() => onSave({ name: found.name, ...(found.realm ? { realm: found.realm } : {}) })}>{t("profile.edit.armoryTakeName", { name: found.name })}</Button>
                    </>
                )}
                {found?.state === "found" && (
                    <div className="pf-logrow">
                        {cls && <WowIcon name={cls.icon} size={26} />}
                        <div className="pf-logname">
                            <span className={color.className} style={color.style}>{found.name}</span>
                            <span className="kicker">
                                {[cls ? classLabel(cls.id, cls.label) : "", found.level ? t("profile.edit.armoryLevel", { level: found.level }) : "", found.guild, found.realm].filter(Boolean).join(" · ")}
                            </span>
                            {otherClass && <span className="pf-err">{t("profile.edit.armoryOtherClass")}</span>}
                        </div>
                        {found.armoryUrl && <a className="pf-armory-open" href={found.armoryUrl} target="_blank" rel="noopener noreferrer">{t("profile.edit.armoryOpen")}<ExternalIcon /></a>}
                        <Button variant="go" size="sm" running={busy} disabled={otherClass} onClick={() => onSave({ fromArmory: hit?.q || "" })}>{t("profile.edit.pick")}</Button>
                    </div>
                )}
            </div>
        </div>
    );
}
