"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { APP_ROUTES } from "@/config/appUrls";
import type { DatasetPlus } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { countContents, readDatasetContents } from "@/lib/datasetContents";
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
  const { contents, metadata } = useMemo(() => {
    const profile = deriveProfileMetadata(dataset.profileRaw);
    const contents = readDatasetContents(dataset.profileRaw, profile);
    // The facts bar counts what "Inside this dataset" lists: a database
    // connected twice repeats its tables, each counted once.
    const { files, tables } = countContents(contents);
    return {
      contents,
      metadata: { ...profile, fileCount: files, tableCount: tables },
    };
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

          <DatasetMetadataBar dataset={dataset} metadata={metadata} />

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
