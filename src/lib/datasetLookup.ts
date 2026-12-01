/** The Gateway's `MaximumDatasetQueryPageSize`; larger pages answer 400. */
export const MAX_DATASETS_PER_QUERY = 100;

interface DatasetQueryApi {
  queryDatasets(
    payload: Record<string, unknown>,
  ): Promise<{ items?: unknown[] } | undefined>;
}

/**
 * Loads a known list of datasets with `POST /dataset/query`, in pages the
 * Gateway accepts, and merges the answers. The Gateway refuses paging without
 * ordering, so each page orders by code; callers that care about order
 * restore their own. Fails when any page fails.
 */
export async function queryDatasetsByIds<T = unknown>(
  api: DatasetQueryApi,
  ids: readonly string[],
  fields: readonly string[],
  extra: Record<string, unknown> = {},
): Promise<T[]> {
  const pages: string[][] = [];
  for (let start = 0; start < ids.length; start += MAX_DATASETS_PER_QUERY) {
    pages.push(ids.slice(start, start + MAX_DATASETS_PER_QUERY));
  }
  const answers = await Promise.all(
    pages.map((page) =>
      api.queryDatasets({
        project: { fields: [...fields] },
        ids: page,
        page: { Offset: 0, Size: page.length },
        Order: { Items: ["+code"] },
        ...extra,
      }),
    ),
  );
  return answers.flatMap((answer) => (answer?.items ?? []) as T[]);
}
