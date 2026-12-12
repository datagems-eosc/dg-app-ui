/**
 * Chart line colours from the `globals.css` palette, in a fixed order:
 * blue-600, orange-600, teal-600, violet-600, pink-600. Checked for
 * colour-blind separation and 3:1 contrast on white (12 December 2026).
 */
export const SERIES_COLORS = [
  "#2563eb",
  "#ea580c",
  "#0d9488",
  "#7c3aed",
  "#db2777",
] as const;

export const MAX_SERIES = SERIES_COLORS.length;

/**
 * Gives each newly drawn column the first colour no drawn column uses, and
 * keeps the colours of columns already drawn: colour follows the column,
 * never its position.
 */
export function assignColors(
  drawn: readonly string[],
  previous: Readonly<Record<string, string>>,
): Record<string, string> {
  // No prototype: a column named "constructor" is a column, not a built-in.
  const colors: Record<string, string> = Object.create(null);
  for (const name of drawn) {
    if (Object.hasOwn(previous, name)) colors[name] = previous[name];
  }
  for (const name of drawn) {
    if (Object.hasOwn(colors, name)) continue;
    const used = new Set(Object.values(colors));
    colors[name] =
      SERIES_COLORS.find((color) => !used.has(color)) ?? SERIES_COLORS[0];
  }
  return colors;
}
