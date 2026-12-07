export type DocumentSegmentInput = {
  segment_index: number;
  locator_type: "page" | "slide";
  locator_value: string;
  extracted_text: string;
};

const MAX_SEGMENT_CHARACTERS = 1_200;
const SEGMENT_OVERLAP_CHARACTERS = 120;
const MAX_SEGMENTS = 2_000;
const MAX_INDEXED_TEXT_BYTES = 2 * 1024 * 1024;

function splitIntoChunks(value: string) {
  const characters = Array.from(value);
  const chunks: string[] = [];
  let start = 0;

  while (start < characters.length) {
    let end = Math.min(start + MAX_SEGMENT_CHARACTERS, characters.length);
    if (end < characters.length) {
      const preferredBoundary =
        start + Math.floor(MAX_SEGMENT_CHARACTERS * 0.7);
      for (let index = end - 1; index > preferredBoundary; index -= 1) {
        if (/\s/.test(characters[index]!)) {
          end = index;
          break;
        }
      }
    }

    const chunk = characters.slice(start, end).join("").trim();
    if (chunk) chunks.push(chunk);
    if (end >= characters.length) break;
    start = Math.max(start + 1, end - SEGMENT_OVERLAP_CHARACTERS);
    while (start < characters.length && /\s/.test(characters[start]!))
      start += 1;
  }

  return chunks;
}

export function createDocumentSegments(
  units: Array<{ unit_number: number; extracted_text: string }>,
  locatorType: "page" | "slide",
): DocumentSegmentInput[] {
  const segments: DocumentSegmentInput[] = [];
  let totalTextBytes = 0;
  let totalSegmentBytes = 0;

  for (const unit of units) {
    const text = unit.extracted_text
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    totalTextBytes += Buffer.byteLength(text, "utf8");
    if (totalTextBytes > MAX_INDEXED_TEXT_BYTES)
      throw new Error("text_limit_exceeded");

    for (const chunk of splitIntoChunks(text)) {
      if (segments.length >= MAX_SEGMENTS)
        throw new Error("text_limit_exceeded");
      totalSegmentBytes += Buffer.byteLength(chunk, "utf8");
      if (totalSegmentBytes > MAX_INDEXED_TEXT_BYTES)
        throw new Error("text_limit_exceeded");
      segments.push({
        segment_index: segments.length + 1,
        locator_type: locatorType,
        locator_value: String(unit.unit_number),
        extracted_text: chunk,
      });
    }
  }

  return segments;
}
