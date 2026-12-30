"use client";

import { Button } from "@ui/Button";
import { AnswerPanelActions } from "@ui/chat/answer/AnswerDataPanel";
import { SqlEditor } from "@ui/SqlEditor";
import { Check, Copy, Pencil } from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { formatSql } from "@/lib/powerSearch/formatSql";
import { bindTables } from "@/lib/powerSearch/sqlBinding";
import { type PowerSearchValue, usePowerSearch } from "./PowerSearchContext";
import {
  boundTables,
  datasetLabels,
  editorTableOptions,
  useQueryableTables,
} from "./queryableTables";
import { ReadsFrom } from "./ReadsFrom";
import { SqlQueryRunner } from "./SqlQueryRunner";

interface AnswerSqlViewProps {
  sql: string;
}

const COPIED_FOR_MS = 2000;
const PHONE = "(max-width: 639.98px)";

/** Below the `sm` breakpoint, where the editor opens as a sheet. */
function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(PHONE);
    const change = () => setPhone(query.matches);
    change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return phone;
}

const ignoreEdit = () => {};

/** The SQL, coloured and read only, with the tables it reads marked. */
function SqlRead({ sql }: { sql: string }) {
  return (
    <SqlEditor
      label="SQL behind this answer"
      value={sql}
      onChange={ignoreEdit}
      readOnly
    />
  );
}

/** As `SqlRead`, with the tables matched to the selected datasets. */
function SqlReadWithTables({
  sql,
  powerSearch,
}: {
  sql: string;
  powerSearch: PowerSearchValue;
}) {
  const tablesState = useQueryableTables(
    powerSearch.gateway,
    powerSearch.datasetIds,
  );
  const tables = tablesState.status === "read" ? tablesState.tables : null;
  const labels = useMemo(() => datasetLabels(tables ?? []), [tables]);
  const tableOptions = useMemo(
    () => editorTableOptions(tables ?? [], labels),
    [tables, labels],
  );
  const rows = useMemo(
    () =>
      tablesState.status === "read"
        ? bindTables(sql, tablesState.tables, {}, [], {
            catalogueComplete: tablesState.failedDatasetIds.length === 0,
          }).rows
        : null,
    [sql, tablesState],
  );
  const bound = useMemo(() => boundTables(rows ?? []), [rows]);
  return (
    <>
      <SqlEditor
        label="SQL behind this answer"
        value={sql}
        onChange={ignoreEdit}
        tableOptions={tableOptions}
        bound={bound}
        readOnly
      />
      {rows && <ReadsFrom rows={rows} labels={labels} />}
    </>
  );
}

/** Actions in the panel's top row when it offers one, else above the SQL. */
function Actions({
  fillNarrowRow,
  children,
}: {
  fillNarrowRow: boolean;
  children: ReactNode;
}) {
  const slot = useContext(AnswerPanelActions);
  if (slot) {
    return createPortal(
      <div
        className={`ml-auto flex flex-wrap items-center gap-2 ${
          fillNarrowRow ? "@max-answer-toolbar:w-full" : ""
        }`}
      >
        {children}
      </div>,
      slot,
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {children}
    </div>
  );
}

/**
 * The SQL behind an answer, for everyone: read only with Copy. Users with
 * power-search access open it for editing with Edit query; once open, the
 * editor stays while access is read again or lost, and says why.
 */
export function AnswerSqlView({ sql: original }: AnswerSqlViewProps) {
  // The service sends SQL on one line; it is shown, copied and edited tidied.
  const sql = useMemo(() => formatSql(original), [original]);
  const powerSearch = usePowerSearch();
  const [editing, setEditing] = useState(false);
  // On a phone the editor is a full-height sheet above the chat input;
  // closing it keeps the draft.
  const [sheetOpen, setSheetOpen] = useState(false);
  const phone = useIsPhone();
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const continueRow = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // On a phone, focus follows the sheet: into it on open, back on close.
  useEffect(() => {
    if (!phone || !editing) return;
    if (sheetOpen) heading.current?.focus();
    else if (wasOpen.current)
      continueRow.current?.querySelector("button")?.focus();
    wasOpen.current = sheetOpen;
  }, [phone, editing, sheetOpen]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  if (editing && powerSearch) {
    return (
      <>
        <div
          role={phone && sheetOpen ? "dialog" : undefined}
          aria-modal={phone && sheetOpen ? true : undefined}
          aria-labelledby={phone && sheetOpen ? headingId : undefined}
          onKeyDown={(event) => {
            // The editor's own Escape (closing the table list) comes first.
            if (event.key === "Escape" && phone && !event.defaultPrevented) {
              setSheetOpen(false);
            }
          }}
          className={
            sheetOpen
              ? "max-sm:fixed max-sm:inset-0 max-sm:z-50 max-sm:flex max-sm:flex-col max-sm:overflow-y-auto max-sm:bg-white max-sm:px-4 max-sm:pt-4"
              : "max-sm:hidden"
          }
        >
          <div className="mb-3 flex items-center justify-between sm:hidden">
            <h3
              id={headingId}
              ref={heading}
              tabIndex={-1}
              className="text-body-16-semibold text-slate-850 outline-none"
            >
              Edit query
            </h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSheetOpen(false)}
            >
              Close editor
            </Button>
          </div>
          <SqlQueryRunner
            sql={sql}
            datasetIds={powerSearch.datasetIds}
            gateway={powerSearch.gateway}
            access={powerSearch.access}
            onRefused={powerSearch.recheck}
          />
        </div>
        {sheetOpen ? null : (
          <div ref={continueRow} className="sm:hidden">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSheetOpen(true)}
            >
              <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
              Continue editing
            </Button>
          </div>
        )}
      </>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const status = powerSearch?.access.status;
  const canEdit = status === "granted";
  const actionClassName = canEdit
    ? "@max-answer-toolbar:flex-1 @max-answer-toolbar:px-2"
    : undefined;

  return (
    <div className="flex flex-col gap-3 pb-1">
      <Actions fillNarrowRow={canEdit}>
        {canEdit && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={actionClassName}
            onClick={() => {
              setEditing(true);
              setSheetOpen(true);
            }}
          >
            <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
            Edit query
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={actionClassName}
          onClick={copy}
          aria-label={copied ? "Copied" : "Copy SQL"}
        >
          {copied ? (
            <Check className="mr-2 h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
      </Actions>
      {powerSearch ? (
        <SqlReadWithTables sql={sql} powerSearch={powerSearch} />
      ) : (
        <SqlRead sql={sql} />
      )}
      {status === "denied" && (
        <p className="text-descriptions-12-regular text-gray-650">
          Editing and running SQL needs power-search access on the datasets it
          reads.
        </p>
      )}
    </div>
  );
}
