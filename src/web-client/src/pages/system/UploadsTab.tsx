import { Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { useT } from "../../i18n";
import Segment from "../../components/ui/form/Segment";
import RaidLoader from "../../components/ui/layout/RaidLoader";
import { lazyWithReload } from "../../lib/app/chunkReload";
import { KeptPanel } from "./SystemTabs";
import ForeverItemsSection from "./ForeverItemsSection";
import RaidArtSection from "./RaidArtSection";

// The "Uploads" tab: the files a full admin puts on the server by hand - raid
// pictures, model figures, the item table of the WoW Forever client. One kind at
// a time (?part=), each with its own list.

// the model upload is rarely used: its code (folder checks, upload loop) stays out of this page's chunk
const RaidplanModelsSection = lazyWithReload(() => import("./RaidplanModelsSection"));

const PARTS = ["art", "models", "items"] as const;
type Part = (typeof PARTS)[number];

export default function UploadsTab() {
    const t = useT();
    const [params, setParams] = useSearchParams();
    const part: Part = PARTS.find((p) => p === params.get("part")) ?? "art";
    const pick = (next: Part) => setParams({ tab: "uploads", part: next }, { replace: true });
    return (
        <>
            <div className="sy-parts">
                <Segment<Part>
                    ariaLabel={t("system.tabs.uploadsAria")}
                    value={part}
                    onChange={pick}
                    options={[
                        { value: "art", label: t("system.raidArt.title") },
                        { value: "models", label: t("system.models.title") },
                        { value: "items", label: t("system.foreverItems.title") },
                    ]}
                />
            </div>
            <KeptPanel active={part === "art"}><RaidArtSection /></KeptPanel>
            <KeptPanel active={part === "models"}>
                <Suspense fallback={<RaidLoader />}><RaidplanModelsSection /></Suspense>
            </KeptPanel>
            <KeptPanel active={part === "items"}><ForeverItemsSection /></KeptPanel>
        </>
    );
}
