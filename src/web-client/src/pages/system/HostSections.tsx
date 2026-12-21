import { useState } from "react";
import type { SystemStatus } from "../../api";
import { useT } from "../../i18n";
import { PartHead } from "../../components/ui/layout/PartHead";
import Badge from "../../components/ui/Badge";
import Bar from "../../components/ui/table/Bar";
import Expand from "../../components/ui/layout/Expand";
import { formatTime } from "../../lib/format";
import { bytes, millis, num, pct, uptime } from "../../lib/system/systemFormat";
import PathText from "./PathText";

// The "Server" tab: "Prozesse auf dem Server" - what else runs on the host (only
// where the server could measure it, Linux) -, "Speicherplatz" - what takes the
// space under data/ - and the details of host and bot.

type Processes = NonNullable<SystemStatus["processes"]>;
type Disk = NonNullable<SystemStatus["disk"]>;

export function ProcessesSection({ processes }: { processes: Processes }) {
    const t = useT();
    const top = Math.max(100, ...processes.list.map((p) => p.cpu));
    return (
        <section className="sy-section">
            <PartHead
                icon="system"
                tone="system"
                title={t("system.procs.title")}
                crumb={t("system.procs.at", { time: formatTime(processes.at) })}
                tip={t("system.procs.title")}
                tipSub={processes.source === "ps" ? t("system.procs.tipPs") : t("system.procs.tip")}
            />
            <ul className="sy-rows">
                {processes.list.map((p) => (
                    <li key={p.pid} className={p.self ? "sy-self" : undefined}>
                        <span className="sy-row-name">
                            <code>{p.name}</code>
                            {p.self && <Badge size="sm" tone="accent">{t("system.procs.self")}</Badge>}
                            <span className="sy-label">{t("system.procs.pid", { pid: p.pid })}</span>
                        </span>
                        <Bar value={p.cpu} max={top} label={t("system.procs.cpu", { cpu: pct(p.cpu) })} tip={t("system.procs.cpuTip")} />
                        <span className="sy-row-fig" data-tip={t("system.procs.memTip")}>{t("system.procs.mem", { mem: pct(p.mem), rss: bytes(p.rss) })}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
}

export function DiskSection({ disk }: { disk: Disk }) {
    const t = useT();
    const [openFiles, setOpenFiles] = useState(false);
    const top = Math.max(1, ...disk.entries.map((e) => e.size));
    return (
        <section className="sy-section">
            <PartHead
                icon="system"
                tone="system"
                title={t("system.disk.title")}
                crumb={t("system.disk.at", { time: formatTime(disk.at) })}
                tip={t("system.disk.title")}
                tipSub={t("system.disk.tip")}
            />
            {disk.entries.length === 0
                ? <p className="hint sy-empty">{t("system.disk.empty")}</p>
                : (
                    <ul className="sy-rows">
                        {disk.entries.map((e) => (
                            <li key={e.name}>
                                <span className="sy-row-name">
                                    <code>{e.dir ? `${e.name}/` : e.name}</code>
                                    {e.dir && <span className="sy-label">{t("system.disk.files", { count: e.files })}</span>}
                                </span>
                                <Bar value={e.size} max={top} label={bytes(e.size)} />
                            </li>
                        ))}
                    </ul>
                )}
            {disk.truncated && <p className="hint">{t("system.disk.truncated")}</p>}
            {disk.files.length > 0 && (
                <div className="sy-slow">
                    <Expand open={openFiles} onToggle={() => setOpenFiles(!openFiles)} label={t("system.disk.biggest", { count: disk.files.length })} />
                    {openFiles && (
                        <ul className="sy-slow-list">
                            {disk.files.map((f) => (
                                <li key={f.path}>
                                    <code><PathText text={f.path} /></code>
                                    <strong>{bytes(f.size)}</strong>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {!disk.known && <p className="hint">{t("system.disk.noSpace")}</p>}
        </section>
    );
}

/** Everything else about host and process: cores, load, swap, heap, Node, uptimes. */
export function HostDetails({ status }: { status: SystemStatus }) {
    const t = useT();
    const c = status.current;
    const i = status.info;
    const rows: [string, string][] = [
        [t("system.details.cpu"), `${i.cpuModel || "–"} · ${t("system.tiles.cores", { count: i.cores })}`],
        [t("system.details.load"), i.loadSupported && c ? `${num(c.load1, 2)} · ${num(c.load5, 2)} · ${num(c.load15, 2)}` : t("system.details.na")],
        [t("system.details.swap"), c && c.swapKnown ? t("system.tiles.swap", { used: bytes(c.swapUsed), total: bytes(c.swapTotal) }) : t("system.details.na")],
        [t("system.details.rss"), c ? bytes(c.rss) : "–"],
        [t("system.details.heap"), c ? t("system.details.heapValue", { used: bytes(c.heapUsed), total: bytes(c.heapTotal), external: bytes(c.external) }) : "–"],
        [t("system.details.loop"), c ? t("system.details.loopValue", { p50: millis(c.loopP50), p99: millis(c.loopP99), max: millis(c.loopMax) }) : "–"],
        [t("system.details.node"), `${i.nodeVersion} · ${i.platform}`],
        [t("system.details.runtime"), i.runtime.kind === "pm2" ? t("system.details.pm2", { id: i.runtime.pmId || "?" }) : i.runtime.kind === "docker" ? t("system.meta.docker") : t("system.details.plain")],
        [t("system.details.processUptime"), uptime(i.processUptime)],
        [t("system.details.hostUptime"), uptime(i.hostUptime)],
    ];
    return (
        <section className="sy-section">
            <PartHead icon="system" tone="system" title={t("system.details.title")} />
            <dl className="sy-dl">
                {rows.map(([k, v]) => (
                    <div key={k} className="sy-dl-row">
                        <dt className="sy-label">{k}</dt>
                        <dd>{v}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}
