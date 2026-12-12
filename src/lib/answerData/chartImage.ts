/**
 * The chart as an image, as displayed: the drawn SVG on a white background,
 * with a title line and a legend naming each drawn column. Built from a copy
 * of the on-screen SVG, so the download never drifts from what is shown.
 */

export interface ChartImageLegendItem {
  label: string;
  color: string;
}

export interface ChartImageOptions {
  title: string;
  legend: readonly ChartImageLegendItem[];
  /** Pixel density of the image; 2 keeps it sharp on high-density screens. */
  scale?: number;
}

const MARGIN = 20;
const TITLE_HEIGHT = 28;
const LEGEND_HEIGHT = 24;
const FONT = "Geist, ui-sans-serif, system-ui, sans-serif";
const SVG_NS = "http://www.w3.org/2000/svg";

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A standalone SVG document: background, title, legend and the chart. */
export function composeChartSvg(
  chart: SVGSVGElement,
  options: ChartImageOptions,
): string {
  const [, , width, height] = (chart.getAttribute("viewBox") ?? "0 0 640 240")
    .split(/\s+/)
    .map(Number);
  const fullWidth = width + MARGIN * 2;
  const top = MARGIN + TITLE_HEIGHT + LEGEND_HEIGHT;
  const fullHeight = top + height + MARGIN;
  let legendX = MARGIN;
  const legend = options.legend
    .map(({ label, color }) => {
      const item = `<rect x="${legendX}" y="${MARGIN + TITLE_HEIGHT + 3}" width="10" height="10" rx="2" fill="${color}"/><text x="${legendX + 16}" y="${MARGIN + TITLE_HEIGHT + 12}" font-size="12" fill="#314158">${escapeXml(label)}</text>`;
      legendX += 32 + label.length * 7;
      return item;
    })
    .join("");
  const body = new XMLSerializer().serializeToString(chart);
  const inner = body.replace(/^<svg\b[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `<svg xmlns="${SVG_NS}" width="${fullWidth}" height="${fullHeight}" viewBox="0 0 ${fullWidth} ${fullHeight}" font-family="${FONT}"><rect width="100%" height="100%" fill="#ffffff"/><text x="${MARGIN}" y="${MARGIN + 16}" font-size="15" font-weight="600" fill="#1d293d">${escapeXml(options.title)}</text>${legend}<g transform="translate(${MARGIN} ${top})">${inner}</g></svg>`;
}

/** The composed chart drawn to a PNG. */
export async function chartToPng(
  chart: SVGSVGElement,
  options: ChartImageOptions,
): Promise<Blob> {
  const svg = composeChartSvg(chart, options);
  const scale = options.scale ?? 2;
  const url = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("The chart image could not be drawn."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = image.width * scale;
    canvas.height = image.height * scale;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The chart image could not be drawn.");
    context.scale(scale, scale);
    context.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error("The chart image could not be drawn.")),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
