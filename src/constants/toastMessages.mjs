export const TOAST_MESSAGES = {
  datasetAddedToCollection: {
    message: "Dataset added successfully to the collection!",
    type: "success",
  },
  datasetAddedToNamedCollection: (collectionName, count = 1) => ({
    message: `${count === 1 ? "Dataset" : `${count} datasets`} added to ${collectionName}.`,
    type: "success",
  }),
  datasetAddedToMultipleCollections: (count) => ({
    message: `${count} collections updated.`,
    type: "success",
  }),
  datasetRemovedFromCollection: (collectionName) => ({
    message: collectionName
      ? `Dataset removed from ${collectionName} successfully.`
      : "Dataset removed from collection.",
    type: "success",
  }),
  datasetsRemovedFromCollection: (count, collectionName) => ({
    message: collectionName
      ? `${count} datasets removed from ${collectionName}.`
      : `${count} datasets removed from collection.`,
    type: "success",
  }),
  datasetRemoveFailed: {
    message: "Failed to remove dataset from collection. Please try again.",
    type: "error",
  },
  collectionDeleted: {
    message: "Collection deleted successfully!",
    type: "success",
  },
  collectionDeleteFailed: {
    message: "Failed to delete collection. Please try again.",
    type: "error",
  },
};
