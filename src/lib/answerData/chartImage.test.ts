import { describe, expect, it } from "vitest";
import { composeChartSvg } from "./chartImage";

function chart() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 600 240");
  const line = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "polyline",
  );
  line.setAttribute("points", "0,0 10,10");
  line.setAttribute("stroke", "#2563eb");
  svg.append(line);
  return svg;
}

describe("composeChartSvg", () => {
  it("puts the chart on a white background with its title and legend", () => {
    const out = composeChartSvg(chart(), {
      title: "31 rows · 1 Jul 2020 – 31 Jul 2020",
      legend: [
        { label: "Min tmin (°C)", color: "#2563eb" },
        { label: "Max tmax (°C)", color: "#ea580c" },
      ],
    });
    expect(out).toContain('fill="#ffffff"');
    expect(out).toContain("31 rows · 1 Jul 2020 – 31 Jul 2020");
    expect(out).toContain("Min tmin (°C)");
    expect(out).toContain('fill="#ea580c"');
    expect(out).toContain("polyline");
    expect(out).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="640" height="332"/,
    );
  });

  it("escapes text in the title and legend", () => {
    const out = composeChartSvg(chart(), {
      title: "a < b & c",
      legend: [{ label: "<x>", color: "#000" }],
    });
    expect(out).toContain("a &lt; b &amp; c");
    expect(out).toContain("&lt;x&gt;");
  });
});
