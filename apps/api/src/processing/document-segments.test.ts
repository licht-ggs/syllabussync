import { describe, expect, it } from "vitest";
import { createDocumentSegments } from "./document-segments.js";

describe("document segment creation", () => {
  it("keeps source locators and overlapping context across long text", () => {
    const text = `${"a".repeat(1_100)} ${"b".repeat(500)}`;
    const segments = createDocumentSegments(
      [
        { unit_number: 4, extracted_text: text },
        { unit_number: 5, extracted_text: "  Second source unit  " },
      ],
      "slide",
    );

    expect(segments.length).toBe(3);
    expect(segments[0]).toMatchObject({
      segment_index: 1,
      locator_type: "slide",
      locator_value: "4",
    });
    expect(segments[1]).toMatchObject({
      segment_index: 2,
      locator_value: "4",
    });
    expect(segments[2]).toMatchObject({
      segment_index: 3,
      locator_value: "5",
      extracted_text: "Second source unit",
    });
    expect(segments[0]!.extracted_text.slice(-120)).toBe(
      segments[1]!.extracted_text.slice(0, 120),
    );
  });

  it("rejects indexed text beyond the bounded document limit", () => {
    expect(() =>
      createDocumentSegments(
        [{ unit_number: 1, extracted_text: "x".repeat(2 * 1024 * 1024 + 1) }],
        "page",
      ),
    ).toThrow("text_limit_exceeded");
  });

  it("counts overlap toward the total size sent for persistence", () => {
    expect(() =>
      createDocumentSegments(
        [{ unit_number: 1, extracted_text: "x".repeat(2 * 1024 * 1024) }],
        "page",
      ),
    ).toThrow("text_limit_exceeded");
  });
});
