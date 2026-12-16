import { describe, expect, it } from "vitest";
import { listItemLabels, negativeAmount } from "./values";

const list = (raw: unknown, text: string | null) => ({ raw, text, format: "list" as const });

describe("listItemLabels: the API's words for the items of a list value", () => {
  it("matches each stored item with its part of the labelled text, in the language's separator", () => {
    expect([...listItemLabels(list(["booking_coordinator", "accountant"], "منسقة الحجوزات، المحاسب"), "، ")]).toEqual([
      ["booking_coordinator", "منسقة الحجوزات"],
      ["accountant", "المحاسب"],
    ]);
    expect(listItemLabels(list([5, true], "Friday, Yes"), ", ").get("5")).toBe("Friday");
  });

  it("gives no words when a label holds the separator itself, rather than the wrong ones", () => {
    expect(listItemLabels(list(["a", "b"], "Kitchen, large, Bath"), ", ").size).toBe(0);
  });

  it("gives no words for an empty list, another separator, a masked list or no value", () => {
    expect(listItemLabels(list([], ""), ", ").size).toBe(0);
    expect(listItemLabels(list(["a", "b"], "أ، ب"), ", ").size).toBe(0);
    expect(listItemLabels({ raw: ["***4567"], text: '["***4567"]', format: "masked" }, ", ").size).toBe(0);
    expect(listItemLabels(null, ", ").size).toBe(0);
  });
});

describe("negativeAmount", () => {
  it("finds a negative number inside a formatted amount, and nothing in a positive one", () => {
    expect(negativeAmount("-50.00 د.إ")).toEqual({ before: "", number: "-50.00", after: " د.إ" });
    expect(negativeAmount("AED -1,250.00")).toEqual({ before: "AED ", number: "-1,250.00", after: "" });
    expect(negativeAmount("240.00 د.إ")).toBeNull();
  });
});
