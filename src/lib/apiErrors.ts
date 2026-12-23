export enum ApiErrorMessage {
  NO_AUTH_TOKEN = "No authentication token available",
  FETCH_DATASETS_FAILED = "Failed to fetch datasets",
  FETCH_COLLECTIONS_FAILED = "Failed to fetch collections",
  SEARCH_IN_DATA_FAILED = "Failed to search in data",
  FETCH_FIELDS_OF_SCIENCE_FAILED = "Failed to fetch fields of science",
  FETCH_GRANTS_FAILED = "Failed to fetch grants",
  UNEXPECTED_ERROR = "An unexpected error occurred",
  NO_ACCESS_TOKEN = "No access token available",
  NO_AUTH_TOKEN_OR_FAVORITES_ID = "No authentication token or favorites collection ID",
  NO_CONVERSATION_ID = "No conversation ID returned from server",
  NO_AUTH_TOKEN_FOUND = "No authentication token found. Please log in again.",
  FETCH_DATASET_DETAILS_FAILED = "Failed to fetch dataset details. Please try again.",
  UPLOAD_DATASET_FAILED = "Failed to upload dataset files",
  SMART_SEARCH_FAILED = "Smart search is not available right now. Try again, or turn off Smart search to search dataset names and descriptions.",
  LOAD_MORE_DATASETS_FAILED = "Couldn't load more datasets. Try again.",
  ANALYSIS_FAILED = "Analysis failed.",
  ANSWER_FAILED = "This question can't be answered from the selected data.",
  ANSWER_PART_FAILED = "Part of this answer couldn't be loaded.",
  // Classified Gateway failures; see lib/gatewayError.
  GATEWAY_UNAVAILABLE = "The service is temporarily unavailable.",
  GATEWAY_GENERIC = "Something went wrong.",
}

const UI_MESSAGES: ReadonlySet<string> = new Set(
  Object.values(ApiErrorMessage),
);

export const uiMessageOr = (err: unknown, fallback: string): string =>
  err instanceof Error && UI_MESSAGES.has(err.message) ? err.message : fallback;
