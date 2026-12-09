export const METADATA_WORKFLOW_STORAGE_PREFIX = "metadata-update:";

export function clearMetadataWorkflowReferences(): void {
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[kind];
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key?.startsWith(METADATA_WORKFLOW_STORAGE_PREFIX)) {
          storage.removeItem(key);
        }
      }
    } catch {
      continue;
    }
  }
}
