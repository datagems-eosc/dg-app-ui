import { Button } from "@ui/Button";
import type { BindingRow } from "@/lib/powerSearch/sqlBinding";

const UNBOUND_TEXT: Record<
  Exclude<BindingRow["status"], "matched" | "chosen">,
  string
> = {
  unmatched: "not in your selected datasets",
  ambiguous: "in several selected datasets",
  "needs-choice": "tables didn’t load",
};

/**
 * Which tables the SQL reads: table · dataset for each, in the read-only SQL
 * view and, with Change, in the editor once every table is bound.
 */
export function ReadsFrom({
  rows,
  labels,
  onChange,
}: {
  rows: readonly BindingRow[];
  labels: ReadonlyMap<string, string>;
  onChange?: () => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-body-14-regular text-gray-650">
      Reads from
      {rows.map((row) =>
        row.table ? (
          <span
            key={row.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-descriptions-12-regular text-slate-850"
          >
            <code className="font-mono">{row.table.name}</code>·{" "}
            {labels.get(row.table.datasetId) ?? row.table.datasetName}
          </span>
        ) : (
          <span
            key={row.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-amber-300 bg-amber-50 px-2.5 text-descriptions-12-regular text-amber-800"
          >
            <code className="font-mono">{row.name}</code>·{" "}
            {UNBOUND_TEXT[row.status]}
          </span>
        ),
      )}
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
