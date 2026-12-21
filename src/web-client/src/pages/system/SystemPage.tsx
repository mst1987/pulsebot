// "Systemstatus" (docs/system-status.md): where the load on the server comes
// from, and whether the server is too small. Full admins only - the menu
// entry, the route guard in App.tsx and, for real, the API (adminOnly).
//
// One subject per tab (SystemTabs.tsx): the verdict with the five tiles, the
// slowest requests, the server itself (its busiest processes, the space under
// data/, the details), the backup, and the files an admin uploads by hand.
// Refreshes every 15 s while the browser tab is visible; the processes and the
// disk walk are measured anew only on opening and on the refresh button.
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { getBackupStatus, getSystemStatus, type SystemStatus } from "../../api";
import { useApi } from "../../hooks/useApi";
import { useVisiblePoll } from "../../hooks/useVisiblePoll";
import { usePersistedState } from "../../lib/ui/persistedState";
import AsyncView from "../../components/ui/layout/AsyncView";
import PageHead from "../../components/ui/layout/PageHead";
import Badge from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { RefreshIcon } from "../../components/ui/icons/icons";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import { useT } from "../../i18n";
import { POLL_MS, mergePoll, uptime, type Range } from "../../lib/system/systemFormat";
import { tabOf, type SystemTab } from "../../lib/system/systemTabs";
import Verdict from "./Verdict";
import { Tiles } from "./Tiles";
import BackupSection from "./BackupSection";
import RoutesSection from "./RoutesSection";
import UploadsTab from "./UploadsTab";
import { DiskSection, HostDetails, ProcessesSection } from "./HostSections";
import { KeptPanel, SystemTabs } from "./SystemTabs";
import "../../styles/system.css";

export default function SystemPage() {
    const t = useT();
    const status = useApi(() => getSystemStatus({ processes: true }), []);
    // loaded here, not in its tab: the tab row marks a backup that needs a look
    const backup = useApi(() => getBackupStatus(), []);
    const [params, setParams] = useSearchParams();
    const tab = tabOf(params.get("tab"));
    const [range, setRange] = usePersistedState<Range>("system-range", "hour");
    const [refreshing, setRefreshing] = useState(false);

    useVisiblePoll(() => {
        getSystemStatus()
            .then((next) => status.setData((prev) => mergePoll(prev, next)))
            // a failed poll keeps the figures on screen; the next one tries again in 15 s
            .catch(() => undefined);
    }, POLL_MS, !!status.data);

    const refresh = () => {
        setRefreshing(true);
        getSystemStatus({ processes: true, disk: true })
            .then((next) => status.setData(next))
            .catch(() => status.reload())
            .finally(() => setRefreshing(false));
    };

    const select = (next: SystemTab) => setParams(next === "overview" ? {} : { tab: next }, { replace: true });

    const panel = (id: SystemTab, children: ReactNode) => (
        <KeptPanel active={tab === id} id={`sy-panel-${id}`} labelledBy={`sy-tab-${id}`}>{children}</KeptPanel>
    );
    const measured = (render: (d: SystemStatus) => ReactNode) => (
        <AsyncView state={status} loading={<RaidLoader text={t("system.loading")} />}>{render}</AsyncView>
    );

    const data = status.data;
    const runtime = data?.info.runtime;
    return (
        <div className="sy-page">
            <PageHead
                icon="system"
                tone="system"
                kicker={t("system.kicker")}
                title={t("system.title")}
                meta={data && (
                    <>
                        <Badge tip={t("system.meta.uptimeTip")} tipSub={t("system.meta.uptimeSub", { host: uptime(data.info.hostUptime) })}>
                            {t("system.meta.uptime", { time: uptime(data.info.processUptime) })}
                        </Badge>
                        {runtime && runtime.kind !== "node" && (
                            <Badge tip={t("system.meta.runtimeTip")}>{runtime.kind === "pm2" ? t("system.meta.pm2") : t("system.meta.docker")}</Badge>
                        )}
                        <Badge tip={t("system.meta.liveTip")}>{t("system.meta.live")}</Badge>
                    </>
                )}
                action={tab !== "backup" && tab !== "uploads" && (
                    <Button variant="ghost" icon={<RefreshIcon />} running={refreshing} disabled={refreshing || !data} onClick={refresh} data-tip={t("system.refreshTip")}>
                        {t("system.refresh")}
                    </Button>
                )}
            />
            <SystemTabs current={tab} backup={backup.data?.light} onSelect={select} />
            {panel("overview", measured((d) => (
                <>
                    <Verdict status={d} />
                    <Tiles status={d} range={range} onRange={setRange} />
                </>
            )))}
            {panel("requests", measured((d) => <RoutesSection requests={d.requests} />))}
            {panel("server", measured((d) => (
                <>
                    <div className="sy-cols">
                        {d.processes && d.processes.list.length > 0 && <ProcessesSection processes={d.processes} />}
                        {d.disk && <DiskSection disk={d.disk} />}
                    </div>
                    <HostDetails status={d} />
                </>
            )))}
            {panel("backup", <BackupSection status={backup} />)}
            {panel("uploads", <UploadsTab />)}
        </div>
    );
}
