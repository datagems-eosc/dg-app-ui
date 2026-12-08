/**
 * Test stand-in for SqlEditor. CodeMirror edits through contenteditable,
 * which jsdom does not implement, so components that hold a SqlEditor are
 * tested against this textarea with the same props. The real editor is
 * covered by CodeMirrorSqlEditor.test.tsx and the power-user SQL browser
 * check.
 *
 * Test use only: Biome's noRestrictedImports rejects `*.testStub` imports
 * outside test files.
 */
import type { SqlEditorProps } from "./SqlEditor";

export function SqlEditor({
  label,
  value,
  onChange,
  onSubmit,
  readOnly,
  placeholder,
  describedBy,
}: SqlEditorProps) {
  return (
    <textarea
      aria-label={label}
      aria-describedby={describedBy}
      value={value}
      readOnly={readOnly}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          onSubmit?.();
        }
      }}
    />
  );
}
