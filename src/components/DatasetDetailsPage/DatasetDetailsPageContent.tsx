"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { APP_ROUTES } from "@/config/appUrls";
import type { DatasetPlus } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import {
  countContents,
  hasDatasetContents,
  readDatasetContents,
} from "@/lib/datasetContents";
import { sharingStateFromLegacyAccess } from "@/lib/datasetPermissions/model";
import { deriveProfileMetadata } from "@/lib/datasetProfileMetadata";
import { getNavigationUrl } from "@/lib/utils";
import DatasetContents from "./DatasetContents/DatasetContents";
import styles from "./DatasetDetailsPageContent.module.scss";
import DatasetHeader from "./DatasetHeader/DatasetHeader";
import DatasetMetadataBar from "./DatasetMetadataBar/DatasetMetadataBar";
import DatasetOverview from "./DatasetOverview/DatasetOverview";
import DatasetRecommendationsSection from "./DatasetRecommendationsSection/DatasetRecommendationsSection";
import DatasetSidebar from "./DatasetSidebar/DatasetSidebar";
import { DATASET_CONTENTS_HEADING_ID } from "./datasetContentsAnchor";

interface DatasetDetailsPageContentProps {
  dataset: DatasetPlus;
  /** The fields-of-science names are still loading. */
  fieldsOfSciencePending?: boolean;
  returnToRoles?: boolean;
}

export default function DatasetDetailsPageContent({
  dataset,
  fieldsOfSciencePending = false,
  returnToRoles = false,
}: DatasetDetailsPageContentProps) {
  const router = useRouter();
  const { downloadDatasetFile, sessionPrincipalId } = useApi();

  // The profile is read once, for the facts bar and "Inside this dataset".
  const { contents, metadata, counts } = useMemo(() => {
    const metadata = deriveProfileMetadata(dataset.profileRaw);
    const contents = readDatasetContents(dataset.profileRaw, metadata);
    return { contents, metadata, counts: countContents(contents) };
  }, [dataset.profileRaw]);

  // Anything that is not "Open Access" used to become "Restricted" here, which
  // turned every dataset whose publication we cannot establish into a warning
  // badge. A source that carries the legacy binary label still maps to it; a
  // source that carries an explicit sharing state wins; everything else stays
  // unknown.
  const sharing =
    dataset.sharing ?? sharingStateFromLegacyAccess(dataset.access);

  // `undefined` means the permission evidence was unreadable, `[]` that the
  // read returned nothing to display. The distinction is passed on rather than
  // collapsed, because the two states read differently to a user.
  const permissions = dataset.permissions;
  const hasBrowsePermission = permissions?.includes("Browse") ?? false;
  const hasEditPermission = permissions?.includes("Edit") ?? false;
  const hasDownloadPermission = permissions?.includes("Download") ?? false;
  const hasManagePermission = permissions?.includes("Manage") ?? false;
  return (
    <div className={styles.datasetDetailsPageContent}>
      <div className={styles.datasetDetailsPageContent__container}>
        <div className={styles.datasetDetailsPageContent__wrapper}>
          <div className={styles.datasetDetailsPageContent__header}>
            {hasDatasetContents(contents) && (
              <a
                href={`#${DATASET_CONTENTS_HEADING_ID}`}
                onClick={() =>
                  document
                    .getElementById(DATASET_CONTENTS_HEADING_ID)
                    ?.focus({ preventScroll: true })
                }
                className="sr-only scroll-mt-20 rounded-full border border-slate-300 bg-white text-sm font-medium text-gray-750 focus:not-sr-only focus:inline-block focus:self-start focus:px-3 focus:py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-850"
              >
                Skip to dataset contents
              </a>
            )}
            <div className={styles.datasetDetailsPageContent__actions}>
              <button
                onClick={() =>
                  returnToRoles
                    ? router.push(getNavigationUrl(APP_ROUTES.SETTINGS_ROLES))
                    : router.back()
                }
                className={styles.datasetDetailsPageContent__backButton}
              >
                <ArrowLeft
                  className={styles.datasetDetailsPageContent__backIcon}
                />
                Back
              </button>
            </div>
            <DatasetHeader dataset={dataset} />
          </div>

          <DatasetMetadataBar
            dataset={dataset}
            metadata={metadata}
            counts={counts}
          />

          <DatasetOverview
            dataset={dataset}
            fieldsOfSciencePending={fieldsOfSciencePending}
            aside={
              <DatasetSidebar
                dataset={dataset}
                sharing={sharing}
                permissions={permissions}
                hasBrowsePermission={hasBrowsePermission}
                hasEditPermission={hasEditPermission}
                hasDownloadPermission={hasDownloadPermission}
                hasManagePermission={hasManagePermission}
              />
            }
          />

          <DatasetContents
            datasetId={dataset.id}
            contents={contents}
            download={downloadDatasetFile}
            principalId={sessionPrincipalId}
            canDownload={hasDownloadPermission}
          />

          <DatasetRecommendationsSection datasetId={dataset.id} />
        </div>
      </div>
    </div>
  );
}
