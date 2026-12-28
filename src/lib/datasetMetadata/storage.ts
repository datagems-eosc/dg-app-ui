export const METADATA_WORKFLOW_STORAGE_PREFIX = "metadata-update:";

export function clearMetadataWorkflowReferences(): void {
  try {
    const storage = window.localStorage;
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith(METADATA_WORKFLOW_STORAGE_PREFIX)) {
        storage.removeItem(key);
      }
    }
  } catch {
    return;
  }
}
