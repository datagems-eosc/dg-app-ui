import { Button } from "@ui/Button";
import type { BindingRow } from "@/lib/powerSearch/sqlBinding";
import { middleEllipsis } from "@/lib/utils";

const UNBOUND_TEXT: Record<
  Exclude<BindingRow["status"], "matched" | "chosen">,
  string
> = {
  unmatched: "not in your selected datasets",
  ambiguous: "in several selected datasets",
  "needs-choice": "tables didn’t load",
};

/** The chosen table is one the SQL name matches (case, `public.` as SQL reads them). */
const sameTable = (row: BindingRow, tableKey: string) =>
  row.candidates.some((candidate) => candidate.key === tableKey);

const CHIP =
  "inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-descriptions-12-regular";

/**
 * Which tables the SQL reads: table · dataset for each, in the read-only SQL
 * view and, with Change, in the editor once every table is bound. A table
 * chosen for a different SQL name shows both; `missing` names columns the
 * SQL uses that the chosen table doesn't have.
 */
export function ReadsFrom({
  rows,
  labels,
  missing,
  onChange,
}: {
  rows: readonly BindingRow[];
  labels: ReadonlyMap<string, string>;
  missing?: ReadonlyMap<string, readonly string[]>;
  onChange?: () => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-body-14-regular text-gray-650">
      Reads from
      {rows.map((row) => {
        if (!row.table) {
          return (
            <span
              key={row.id}
              className={`${CHIP} border-dashed border-amber-300 bg-amber-50 text-amber-800`}
            >
              <code className="truncate font-mono">{row.name}</code>·{" "}
              {UNBOUND_TEXT[row.status]}
            </span>
          );
        }
        const same = sameTable(row, row.table.key);
        const dataset =
          labels.get(row.table.datasetId) ?? row.table.datasetName;
        const lacks = missing?.get(row.id) ?? [];
        const full = [
          same ? row.table.name : `${row.name} → ${row.table.name}`,
          dataset,
          lacks.length > 0 ? `lacks ${lacks.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <span
            key={row.id}
            title={full}
            className={`${CHIP} ${
              lacks.length > 0
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-850"
            }`}
          >
            <span className="sr-only">{full}</span>
            <span
              aria-hidden="true"
              className="flex min-w-0 items-center gap-1.5"
            >
              {same ? null : (
                <>
                  <code className="font-mono">{row.name}</code>→
                </>
              )}
              <code className="font-mono">
                {middleEllipsis(row.table.name)}
              </code>
              <span className="truncate">· {dataset}</span>
              {lacks.length > 0 ? (
                <span className="truncate">· lacks {lacks.join(", ")}</span>
              ) : null}
            </span>
          </span>
        );
      })}
      {onChange && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shadow-none"
          onClick={onChange}
        >
          Change
        </Button>
      )}
    </div>
  );
}
