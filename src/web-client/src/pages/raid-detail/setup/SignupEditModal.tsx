// "Anmeldung bearbeiten" (#521): the orga changes one raider's signup right in
// the setup editor — status, character, spec. Compact on purpose: the status as
// a segment, the characters as chips, the specs of the class as buttons, a spec
// the profile lacks dashed and named in one line. "Anderer Charakter …" names a
// character the profile lacks: name, class of the event's rule set, spec of that
// class — for this raid only, the profile stays as it is. With several characters
// in the signup they are listed first, each with its own "take out"; the whole
// signup goes with "Anmeldung entfernen" (both ask first and act at once).
// Deadline and profile do not bind the orga; the server saves it through the
// signup service, so message, talk overview and log follow. Mounted only while
// open, so every opening reads the signup as it is stored now.
import { useEffect, useState } from "react";
import { getSetupSignup, type ApiError, type SetupSignupEdit, type SetupSignupInput } from "../../../api";
import { useApi } from "../../../hooks/useApi";
import { canSave, characterRows, classOf, initialPick, isSigned, optionOf, otherProblem, outsideProfile, pickCharacter, pickClass, pickOther, signupEditInput, type SignupEditPick } from "../../../lib/signups/setupSignupEdit";
import { SIGNUP_STATUS } from "../../../lib/signups/status";
import { wowIconUrl } from "../../../lib/wow/wowIcon";
import { roleLabel, specLabel } from "../../../lib/wow/wowNames";
import { useT } from "../../../i18n";
import { Button, IconButton } from "../../../components/ui/Button";
import { SaveIcon, TrashIcon } from "../../../components/ui/icons/icons";
import Field from "../../../components/ui/form/Field";
import { Modal, useConfirm } from "../../../components/ui/overlay/Modal";
import Segment from "../../../components/ui/form/Segment";
import WowIcon from "../../../components/ui/icons/WowIcon";
import RaidLoader from "../../../components/ui/layout/RaidLoader";
import { classColorProps } from "../../../components/character/ClassSpec";
import SpecTile from "../SpecTile";

/** "Angemeldet mit": the characters of a signup that names several, in the raider's order. */
function SignedCharacters({ data, busy, onRemove }: { data: SetupSignupEdit; busy: boolean; onRemove: (character: string) => void }) {
    const t = useT();
    return (
        <Field label={t("setup.signupEdit.signedWith")}>
            <ul className="se-edit-chars">
                {characterRows(data).map((c) => {
                    const color = classColorProps(c.classColor);
                    return (
                        <li key={c.key}>
                            <WowIcon name={c.icon || "inv_misc_questionmark"} size={22} />
                            <span className={`se-edit-char ${color.className || ""}`} style={color.style}>{c.character}</span>
                            <span className="se-edit-char-spec">{specLabel(c.spec, c.specLabel)}</span>
                            <IconButton size="sm" tone="danger" icon={<TrashIcon />} disabled={busy} tip={t("setup.signupEdit.removeChar", { character: c.character })} onClick={() => onRemove(c.character)} />
                        </li>
                    );
                })}
            </ul>
        </Field>
    );
}

function CharacterChips({ data, pick, onPick, onOther }: { data: SetupSignupEdit; pick: SignupEditPick; onPick: (key: string) => void; onOther: () => void }) {
    const t = useT();
    const current = optionOf(data, pick);
    return (
        <Field label={t("setup.signupEdit.character")}>
            <div className="se-edit-row" role="radiogroup" aria-label={t("setup.signupEdit.character")}>
                {data.options.map((o) => {
                    const on = o.key === current?.key;
                    const color = classColorProps(o.classColor);
                    return (
                        <button key={o.key} type="button" role="radio" aria-checked={on} className={`se-edit-opt${on ? " is-on" : ""}`} data-tip={o.classLabel} onClick={() => onPick(o.key)}>
                            {o.classIcon && <WowIcon name={o.classIcon} size={18} />}
                            <span className={color.className} style={color.style}>{o.character}</span>
                        </button>
                    );
                })}
                <button type="button" role="radio" aria-checked={!!pick.other} className={`se-edit-opt se-edit-new${pick.other ? " is-on" : ""}`} onClick={onOther}>
                    {t("setup.signupEdit.other")}
                </button>
            </div>
        </Field>
    );
}

/** "Anderer Charakter …": the name as typed, the class as icons of the event's rule set. */
function OtherCharacter({ data, pick, onName, onClass }: { data: SetupSignupEdit; pick: SignupEditPick; onName: (name: string) => void; onClass: (id: string) => void }) {
    const t = useT();
    const problem = otherProblem(data, pick);
    const error = problem === "taken"
        ? t("setup.signupEdit.otherTaken")
        : problem === "name" && pick.character.trim() ? t("setup.signupEdit.otherBadName") : undefined;
    const cls = classOf(data, pick.className);
    return (
        <>
            <Field label={t("setup.signupEdit.otherName")} htmlFor="se-edit-name" error={error}>
                <input
                    id="se-edit-name" type="text" maxLength={25} autoFocus autoComplete="off" spellCheck={false}
                    value={pick.character} placeholder={t("setup.signupEdit.otherNamePlaceholder")} onChange={(e) => onName(e.target.value)}
                />
            </Field>
            <Field label={cls ? `${t("setup.signupEdit.otherClass")} · ${cls.label}` : t("setup.signupEdit.otherClass")}>
                <div className="se-edit-row" role="radiogroup" aria-label={t("setup.signupEdit.otherClass")}>
                    {data.classes.map((c) => {
                        const on = c.id === pick.className;
                        return (
                            <button key={c.id} type="button" role="radio" aria-checked={on} aria-label={c.label} className={`se-edit-opt se-edit-cls${on ? " is-on" : ""}`} data-tip={c.label} onClick={() => onClass(c.id)}>
                                <WowIcon name={c.icon || "inv_misc_questionmark"} size={22} />
                            </button>
                        );
                    })}
                </div>
            </Field>
        </>
    );
}

function SpecChoice({ data, start, pick, onSpec }: { data: SetupSignupEdit; start: SignupEditPick; pick: SignupEditPick; onSpec: (key: string) => void }) {
    const t = useT();
    if (pick.other) {
        // a named character: the specs of its class — for this raid only, the profile stays as it is
        const cls = classOf(data, pick.className);
        if (!cls) return null;
        return (
            <Field label={t("setup.signupEdit.spec")} hint={t("setup.signupEdit.otherHint")}>
                <div className="se-edit-row" role="radiogroup" aria-label={t("setup.signupEdit.spec")}>
                    {cls.specs.map((s) => {
                        const on = s.key === pick.spec;
                        const name = specLabel(s.key, s.label);
                        return (
                            <button key={s.key} type="button" role="radio" aria-checked={on} className={`se-edit-opt${on ? " is-on" : ""}`} data-tip={name} data-tip-sub={roleLabel(s.role)} onClick={() => onSpec(s.key)}>
                                <WowIcon name={s.icon || "inv_misc_questionmark"} size={18} />
                                <span>{name}</span>
                            </button>
                        );
                    })}
                </div>
            </Field>
        );
    }
    const option = optionOf(data, pick);
    if (!option) return null;
    const chosen = option.specs.find((s) => s.key === pick.spec);
    // named once the orga picks such a spec — the one the raider signed up with needs no sentence (a raider without a profile has none in it)
    const hint = chosen && outsideProfile(data, pick) && pick.spec !== start.spec
        ? t("setup.signupEdit.notInProfileHint", { spec: specLabel(chosen.key, chosen.label), character: option.character })
        : undefined;
    return (
        <Field label={t("setup.signupEdit.spec")} hint={hint}>
            <div className="se-edit-row" role="radiogroup" aria-label={t("setup.signupEdit.spec")}>
                {option.specs.map((s) => {
                    const on = s.key === pick.spec;
                    const name = specLabel(s.key, s.label);
                    return (
                        <button
                            key={s.key} type="button" role="radio" aria-checked={on}
                            className={`se-edit-opt${on ? " is-on" : ""}${s.inProfile ? "" : " se-edit-off"}`}
                            data-tip={name} data-tip-sub={s.inProfile ? roleLabel(s.role) : `${roleLabel(s.role)} · ${t("setup.signupEdit.notInProfile")}`}
                            onClick={() => onSpec(s.key)}
                        >
                            <WowIcon name={s.icon || "inv_misc_questionmark"} size={18} />
                            <span>{name}</span>
                        </button>
                    );
                })}
            </div>
        </Field>
    );
}

/** Whose signup: the character is the one the place (or the list) shows. */
export type SignupEditPerson = { userId: string; character: string; classColor: string; iconUrl?: string };

/** The dialog for one raider: from the setup (group, bench or "Angemeldet") and from the signup list. */
export function SignupEditModal({ eventId, person, onClose, onSave, onRemove }: {
    eventId: string;
    person: SignupEditPerson;
    onClose: () => void;
    onSave: (input: SetupSignupInput) => Promise<void>;
    /** One character out of the signup, without `character` the whole signup. */
    onRemove: (input: { userId: string; character?: string }) => Promise<void>;
}) {
    const t = useT();
    const ask = useConfirm();
    const signup = useApi(() => getSetupSignup(eventId, person.userId), [eventId, person.userId]);
    const data = signup.data;
    const [start, setStart] = useState<SignupEditPick | null>(null);
    const [pick, setPick] = useState<SignupEditPick | null>(null);
    const [saving, setSaving] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [failed, setFailed] = useState("");
    useEffect(() => {
        if (!data) return;
        const first = initialPick(data, person.character);
        setStart(first);
        setPick(first);
    }, [data, person.character]);

    // the caller's character was just taken out: the head shows the one the dialog edits now
    const moved = data && start && data.characters.length && !isSigned(data, person.character) ? characterRows(data).find((c) => c.character === start.character) : undefined;
    const name = moved?.character || person.character;

    const save = async () => {
        if (!start || !pick) return;
        setSaving(true);
        setFailed("");
        try {
            await onSave(signupEditInput(person.userId, start, pick));
            onClose();
        } catch (e) {
            setFailed((e as ApiError).message || t("setup.signupEdit.failed"));
            setSaving(false);
        }
    };
    /** Asks, removes at once; a character less keeps the dialog open on what is left. */
    const remove = async (character?: string) => {
        const whole = character === undefined;
        const ok = await ask(whole
            ? { title: t("setup.signupEdit.removeTitle", { character: name }), text: t("setup.signupEdit.removeText"), action: t("setup.signupEdit.remove"), icon: <TrashIcon /> }
            : { title: t("setup.signupEdit.removeCharTitle", { character }), text: t("setup.signupEdit.removeCharText", { character }), action: t("common.remove"), icon: <TrashIcon /> });
        if (!ok) return;
        setRemoving(true);
        setFailed("");
        try {
            await onRemove(whole ? { userId: person.userId } : { userId: person.userId, character });
            if (whole) onClose();
            else signup.reload();
        } catch (e) {
            setFailed((e as ApiError).message || t("setup.signupEdit.removeFailed"));
        } finally {
            setRemoving(false);
        }
    };
    const absent = pick?.status === "absence";
    const several = !!data && data.status !== "absence" && data.characters.length > 1;
    return (
        <Modal
            open onClose={onClose} tone="raids" width={560}
            icon={moved ? <SpecTile iconUrl={moved.icon ? wowIconUrl(moved.icon, 36) : undefined} classColor={moved.classColor} /> : <SpecTile iconUrl={person.iconUrl} classColor={person.classColor} />}
            kicker={t("setup.signupEdit.kicker")} title={name}
            hint={t("setup.signupEdit.hint")}
            footer={(
                <>
                    <Button variant="danger" icon={<TrashIcon />} running={removing} disabled={!data || saving} onClick={() => void remove()}>{t("setup.signupEdit.remove")}</Button>
                    <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button variant="go" icon={<SaveIcon />} running={saving} disabled={!data || !start || !pick || removing || !canSave(data, start, pick)} onClick={save}>{t("common.save")}</Button>
                </>
            )}
        >
            {signup.error && <p className="field-error">{t("setup.signupEdit.loadFailed", { message: signup.error.message })}</p>}
            {!signup.error && (!data || !pick) && <RaidLoader text={t("setup.signupEdit.loading")} compact />}
            {data && pick && (
                <div className="se-edit">
                    {several && <SignedCharacters data={data} busy={removing || saving} onRemove={(c) => void remove(c)} />}
                    <Field label={t("setup.signupEdit.status")}>
                        <Segment
                            size="sm" ariaLabel={t("setup.signupEdit.status")} value={pick.status}
                            options={data.statuses.map((s) => ({ value: s, label: SIGNUP_STATUS[s].label, tip: SIGNUP_STATUS[s].tip }))}
                            onChange={(status) => setPick({ ...pick, status })}
                        />
                    </Field>
                    {absent && <p className="se-note">{t("setup.signupEdit.absenceHint")}</p>}
                    {!absent && <CharacterChips data={data} pick={pick} onPick={(key) => setPick(pickCharacter(data, pick, key))} onOther={() => setPick(pickOther(data, pick))} />}
                    {!absent && pick.other && <OtherCharacter data={data} pick={pick} onName={(character) => setPick({ ...pick, character })} onClass={(id) => setPick(pickClass(data, pick, id))} />}
                    {!absent && start && <SpecChoice data={data} start={start} pick={pick} onSpec={(spec) => setPick({ ...pick, spec })} />}
                    {failed && <p className="field-error" role="alert">{failed}</p>}
                </div>
            )}
        </Modal>
    );
}
