import { useEffect, useMemo, useState } from "react";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { useGlobalPermissions } from "@/hooks/useGlobalPermissions";
import { canChatWithDataset } from "@/lib/chatSelection/permission";

export function useChatDatasetSearch() {
  const search = useDatasetSearch({ scope: { kind: "all" } });
  const { permissions, settled } = useGlobalPermissions();
  const [wantedCount, setWantedCount] = useState(1);

  const datasets = useMemo(
    () =>
      search.datasets.filter((dataset) =>
        canChatWithDataset(dataset, permissions),
      ),
    [search.datasets, permissions],
  );

  const isListReady = !search.isLoading && settled && !search.error;
  const needsNextPage =
    isListReady &&
    datasets.length < wantedCount &&
    search.hasMore &&
    !search.loadMoreError;
  const isNextPageDue = needsNextPage && !search.isLoadingMore;
  const { onLoadMore } = search;

  useEffect(() => {
    if (search.isLoading) setWantedCount(1);
  }, [search.isLoading]);

  useEffect(() => {
    if (isNextPageDue) void onLoadMore();
  }, [isNextPageDue, onLoadMore]);

  const loadMoreUsable = () => {
    setWantedCount(datasets.length + 1);
    return onLoadMore();
  };

  const isEmpty = datasets.length === 0;
  const failedBeforeFirstUsable = isEmpty ? search.loadMoreError : null;

  return {
    ...search,
    datasets,
    totalCount: undefined,
    isSmartSearchEnabled: false,
    onSmartSearchToggle: undefined,
    isLoading:
      search.isLoading ||
      !settled ||
      (isEmpty && (needsNextPage || search.isLoadingMore)),
    isLoadingMore: search.isLoadingMore || needsNextPage,
    onLoadMore: loadMoreUsable,
    error: search.error ?? failedBeforeFirstUsable,
    reload: search.error ? search.reload : loadMoreUsable,
  };
}
