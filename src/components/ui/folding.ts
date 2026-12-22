"use client";

import {
  type DependencyList,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cutEnd } from "@/lib/datasetOverview";

/** Focus ring and touch target shared by the fold toggles. */
export const foldToggleClass =
  "relative cursor-pointer whitespace-nowrap text-gray-750 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-850 max-lg:after:absolute max-lg:after:-inset-2.5";

const MEASURE = "data-measure-text";

/**
 * A hidden one-line copy of text, drawn from `data-measure-text` by CSS so
 * queries and assistive technology never find it twice.
 */
export const rulerClass =
  "invisible absolute top-0 left-0 whitespace-nowrap after:content-[attr(data-measure-text)]";

export const wrappingRulerClass =
  "invisible absolute top-0 left-0 w-full after:content-[attr(data-measure-text)]";

/**
 * Runs `update` with the node now, whenever the node or one of `watch`
 * changes size and once the web fonts are ready, so measurements follow the
 * real layout.
 */
export function useResize<T extends HTMLElement>(
  ref: RefObject<T | null>,
  update: (node: T) => void,
  deps: DependencyList,
  watch: readonly RefObject<HTMLElement | null>[] = [],
) {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let active = true;
    const run = () => {
      if (active) update(node);
    };
    run();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(run);
    observer?.observe(node);
    for (const other of watch)
      if (other.current) observer?.observe(other.current);
    document.fonts?.ready.then(run);
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, deps);
}

/**
 * Text kept to one line of `box`'s width (less `reserve` px) by `cut`, which
 * gets a test of whether a candidate fits. The candidate is measured in the
 * hidden `ruler` (styled with `rulerClass`), which otherwise holds the whole
 * text: a change of font at the same width (a row turning medium weight)
 * resizes it and measures again. The result belongs to one text: a new text
 * shows whole until it is measured, never the previous text's cut.
 */
export function useShortenedText(
  text: string,
  cut: (text: string, fits: (value: string) => boolean) => string,
  reserve = 0,
) {
  const box = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState({ text, shown: text });
  useResize(
    box,
    (node) => {
      const measure = ruler.current;
      const width = node.clientWidth - reserve;
      if (!measure || width <= 0) return;
      const shown = cut(text, (value) => {
        measure.setAttribute(MEASURE, value);
        return measure.scrollWidth <= width;
      });
      measure.setAttribute(MEASURE, text);
      setMeasured({ text, shown });
    },
    [text, reserve],
    [ruler],
  );
  return {
    box,
    ruler,
    shown: measured.text === text ? measured.shown : text,
  };
}

export function useClampedText(text: string, lines: number) {
  const box = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState({ text, shown: text });
  useResize(
    box,
    (node) => {
      const measure = ruler.current;
      if (!measure || node.clientWidth <= 0) return;
      const line = Number.parseFloat(getComputedStyle(measure).lineHeight);
      if (!line) return;
      const limit = line * lines + 1;
      const shown = cutEnd(text, (value) => {
        measure.setAttribute(MEASURE, value);
        return measure.offsetHeight <= limit;
      });
      measure.setAttribute(MEASURE, text);
      setMeasured({ text, shown });
    },
    [text, lines],
    [ruler],
  );
  return {
    box,
    ruler,
    shown: measured.text === text ? measured.shown : text,
  };
}
