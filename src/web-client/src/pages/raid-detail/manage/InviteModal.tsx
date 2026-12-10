// "Invite callen": pings the raiders of the raid groups of the approved setup
// (groups 1..inviteGroups, from the raid size: a 10 pings groups 1–2) in the
// event channel with "/w <Charakter> inv" — the character being the one the
// caller raids with (inviteCall.js). The dialog shows exactly that line and how
// many are pinged, straight from the server's dry run, before anything goes out.
import { useEffect, useState } from "react";
import { callInvite, previewInviteCall, type ApiError } from "../../../api";
import { Modal } from "../../../components/ui/overlay/Modal";
import { Button } from "../../../components/ui/Button";
import { useToast } from "../../../components/shell/Jobs";
import { inviteWhoSub } from "../../../lib/raids/eventManage";
import type { RaidCtx } from "../meta";
import { useT } from "../../../i18n";

type Preview = { count: number; text: string; groups: number[]; inviteGroups: number; lastGroup: number };

export default function InviteModal({ ctx, open, onClose }: { ctx: RaidCtx; open: boolean; onClose: () => void }) {
    const { data, eventId, onChanged } = ctx;
    const [preview, setPreview] = useState<Preview | null>(null);
    const [problem, setProblem] = useState("");
    const [busy, setBusy] = useState(false);
    const toast = useToast();
    const t = useT();

    useEffect(() => {
        if (!open) return;
        let alive = true;
        setPreview(null);
        setProblem("");
        previewInviteCall(eventId)
            .then((p) => { if (alive) setPreview(p); })
            .catch((err: ApiError) => { if (alive) setProblem(err.message); });
        return () => {
            alive = false;
        };
    }, [open, eventId]);

    const submit = async () => {
        setBusy(true);
        try {
            const r = await callInvite(eventId);
            onClose();
            onChanged(r.message);
        } catch (err) {
            toast((err as ApiError).message, "err");
        } finally {
            setBusy(false);
        }
    };

    const channel = data.event.channelName || data.event.channelId;
    return (
        <Modal
            open={open} onClose={onClose} icon="message" tone="raids"
            kicker={data.event.title} title={t("raidManage.invite.title")} width={460}
            hint={channel ? t("raidManage.invite.hint", { channel }) : undefined}
            footer={(
                <>
                    <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button icon="message" running={busy} disabled={!preview} onClick={submit}>
                        {preview ? t("raidManage.invite.pingCount", { count: preview.count }) : t("raidManage.invite.ping")}
                    </Button>
                </>
            )}
        >
            {problem && <div className="flash flash-err em-flash">{problem}</div>}
            {!problem && (
                <div className={`em-preview${preview ? "" : " is-loading"}`}>
                    <div className="em-cell">
                        <span className="kicker">{t("raidManage.invite.message")}</span>
                        <span className="em-val em-mono" data-tip={preview?.text || ""}>{preview?.text || "…"}</span>
                    </div>
                    <div className="em-cell">
                        <span className="kicker">{t("raidManage.invite.pinged")}</span>
                        <span className="em-val">{preview ? t("raidManage.invite.raiders", { count: preview.count }) : "…"}</span>
                        <span
                            className="em-sub"
                            tabIndex={0}
                            data-tip={t("raidManage.invite.whoTip")}
                            data-tip-sub={preview ? inviteWhoSub(preview) : ""}
                        >
                            {preview ? t("raidManage.invite.groups", { count: preview.groups.length, groups: preview.groups.join(", ") }) : ""}
                        </span>
                    </div>
                </div>
            )}
        </Modal>
    );
}
