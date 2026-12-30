import type { ShownError } from "@/lib/gatewayError";

export interface Message {
  id: string;
  type: "user" | "ai";
  content: string;
  timestamp: Date | string;
  sources?: number;
  relatedDatasetIds?: string[];
  datasetIds?: string[];
  parts?: AnswerPart[];
  hasMissingPart?: boolean;
  error?: ShownError;
  latitude?: number;
  longitude?: number;
  recommendations?: string[];
  recommendationsLoading?: boolean;
  datasetProposal?: ProposedDataset[];
  datasetProposalSubmitting?: boolean;
  datasetProposalResolved?: boolean;
}

export interface ProposedDataset {
  id: string;
  title: string;
  headline?: string;
}

export interface TableData {
  columns: Array<{ columnNumber: number; name: string }>;
  rows: Array<{
    rowNumber: number;
    cells: Array<{ column: string; value?: string | number }>;
  }>;
}

export type AnswerPart =
  | { type: "table"; table: TableData; sqlQuery?: string }
  | { type: "markdown"; markdown: string }
  | { type: "text"; text: string }
  | { type: "noRows" }
  | { type: "unsupported" };

export type TablePart = Extract<AnswerPart, { type: "table" }>;
