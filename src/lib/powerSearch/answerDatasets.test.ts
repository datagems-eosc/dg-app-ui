import { describe, expect, it } from "vitest";
import type { Message } from "@/types/chat";
import { questionDatasetsByAnswer } from "./answerDatasets";

const user = (id: string, datasetIds?: string[]): Message => ({
  id,
  type: "user",
  content: "q",
  timestamp: id,
  datasetIds,
});
const ai = (id: string): Message => ({
  id,
  type: "ai",
  content: "a",
  timestamp: id,
});

describe("questionDatasetsByAnswer", () => {
  it("gives each answer the datasets its question was asked about", () => {
    const answers = questionDatasetsByAnswer([
      user("1", ["era5", "arpav"]),
      ai("2"),
      user("3", ["adige"]),
      ai("4"),
    ]);
    expect(answers.get("2")).toEqual(["era5", "arpav"]);
    expect(answers.get("4")).toEqual(["adige"]);
  });

  it("has nothing for an answer whose question carries no datasets", () => {
    const answers = questionDatasetsByAnswer([
      ai("0"),
      user("1"),
      ai("2"),
      user("3", []),
      ai("4"),
    ]);
    expect(answers.get("0")).toBeUndefined();
    expect(answers.get("2")).toBeUndefined();
    expect(answers.get("4")).toBeUndefined();
  });
});
