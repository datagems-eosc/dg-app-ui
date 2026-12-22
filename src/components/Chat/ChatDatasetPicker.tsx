"use client";

import type { Dataset } from "@/data/dataset";
import AddDatasetsModal from "../AddDatasetsModal";
import { useChatDatasetSearch } from "./useChatDatasetSearch";

interface ChatDatasetPickerProps {
  alreadyInChat: readonly string[];
  isAddDisabled: boolean;
  onAdd: (datasets: Dataset[]) => void;
  onClose: () => void;
}

export default function ChatDatasetPicker({
  alreadyInChat,
  isAddDisabled,
  onAdd,
  onClose,
}: ChatDatasetPickerProps) {
  const search = useChatDatasetSearch();

  return (
    <AddDatasetsModal
      isVisible
      onClose={onClose}
      search={search}
      onRecordsSelected={onAdd}
      alreadyInChat={alreadyInChat}
      isAddDisabled={isAddDisabled}
    />
  );
}
