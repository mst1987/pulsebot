// The raider panel's foot, always at the same place: what the orga does with the
// raider shown - into a group or onto the bench, the check, fixing the place, the
// signup, leading the raid - each only where it applies, the next step filled.
import type { SetupConfirmation } from "../../../../api";
import { Button, IconButton } from "../../../../components/ui/Button";
import { BenchIcon, CheckIcon, CrownIcon, EditIcon, LockIcon, PlusIcon, UnlockIcon, XIcon } from "../../../../components/ui/icons/icons";
import { useT } from "../../../../i18n";

export type RaiderActionSet = {
    /** a proposal or another change of the whole setup is running: the buttons stay, nothing can be clicked */
    busy?: boolean;
    /** into the group where they help most (bench and "Angemeldet") - `full`: no group has a free place */
    onPlace?: () => void;
    full?: boolean;
    onBench?: () => void;
    confirmation?: SetupConfirmation;
    /** set/clear the check (a group place of a posted setup only) */
    onConfirm?: () => void;
    locked?: boolean;
    /** fix/release the place (groups and bench, not "Angemeldet") */
    onLock?: () => void;
    /** "Anmeldung bearbeiten" (#521) */
    onEdit?: () => void;
    /** leads this raid (#1036) */
    leader?: boolean;
    /** "Als Leader setzen" (#1036): a group place of a raid with a leader rule only */
    onLeader?: () => void;
    /** "Leader-Wahl aufheben" (#1036): the leader the orga picked only, the proposal picks again */
    onUnlead?: () => void;
};

export function RaiderActions({ a }: { a: RaiderActionSet }) {
    const t = useT();
    if (!a.onPlace && !a.onBench && !a.onConfirm && !a.onLock && !a.onEdit && !a.onLeader && !a.onUnlead) return null;
    const confirmed = a.confirmation === "confirmed";
    return (
        <footer className="rdr-foot">
            {a.onPlace && (
                <Button
                    variant="go" size="sm" icon={<PlusIcon />} disabled={a.full || a.busy}
                    data-tip={t("setup.panel.placeIn")} data-tip-sub={t(a.full ? "setup.panel.placeFull" : "setup.panel.placeInSub")} onClick={a.onPlace}
                >
                    {t("setup.panel.placeIn")}
                </Button>
            )}
            {a.onConfirm && (
                <Button
                    variant={a.confirmation === "declined" ? "no" : "yes"} size="sm" disabled={a.busy} pressed={!!a.confirmation}
                    icon={a.confirmation === "declined" ? <XIcon /> : <CheckIcon />} aria-pressed={confirmed}
                    data-tip={a.confirmation ? t(`setup.slot.${a.confirmation}`) : t("setup.slot.confirm")}
                    data-tip-sub={a.confirmation ? t(`setup.slot.${a.confirmation}Sub`) : t("setup.slot.confirmSub")}
                    onClick={a.onConfirm}
                >
                    {a.confirmation ? t(`setup.slot.${a.confirmation}`) : t("setup.slot.confirmShort")}
                </Button>
            )}
            {a.onLock && (
                <Button
                    variant="ghost" size="sm" disabled={a.busy} pressed={!!a.locked} icon={a.locked ? <LockIcon /> : <UnlockIcon />}
                    data-tip={a.locked ? t("setup.slot.locked") : t("setup.slot.lock")}
                    data-tip-sub={a.locked ? t("setup.slot.lockedSub") : t("setup.slot.lockSub")}
                    onClick={a.onLock}
                >
                    {a.locked ? t("setup.slot.locked") : t("setup.slot.lock")}
                </Button>
            )}
            {a.onEdit && (
                <Button variant="ghost" size="sm" disabled={a.busy} icon={<EditIcon />} data-tip={t("setup.signupEdit.open")} data-tip-sub={t("setup.signupEdit.openSub")} onClick={a.onEdit}>
                    {t("setup.signupEdit.short")}
                </Button>
            )}
            {a.onBench && <IconButton size="sm" disabled={a.busy} icon={<BenchIcon />} tip={t("setup.panel.toBench")} tipSub={t("setup.panel.toBenchSub")} onClick={a.onBench} />}
            {a.onLeader && (
                <IconButton
                    size="sm" disabled={a.busy} icon={<CrownIcon />} pressed={!!a.leader} className={a.leader ? "rdr-leads" : ""}
                    tip={a.leader ? t("setup.leader.is") : t("setup.leader.set")} tipSub={a.leader ? t("setup.leader.isSub") : t("setup.leader.setSub")}
                    onClick={a.leader ? undefined : a.onLeader}
                />
            )}
            {a.onUnlead && <IconButton size="sm" disabled={a.busy} icon={<XIcon />} tip={t("setup.leader.unset")} tipSub={t("setup.leader.unsetSub")} onClick={a.onUnlead} />}
        </footer>
    );
}
