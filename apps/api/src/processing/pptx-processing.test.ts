import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractPptxSlides } from "./pptx-processing.js";

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries: Record<string, string>) {
  const localRecords: Buffer[] = [];
  const centralRecords: Buffer[] = [];
  let localOffset = 0;

  for (const [name, value] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name);
    const uncompressed = Buffer.from(value);
    const compressed = deflateRawSync(uncompressed);
    const checksum = crc32(uncompressed);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localRecords.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralRecords.push(central, nameBytes);
    localOffset += local.length + nameBytes.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localRecords, centralDirectory, end]);
}

function createPresentation() {
  return createZip({
    "ppt/presentation.xml": `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2" show="0"/></p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>`,
    "ppt/slides/slide1.xml": `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:spTree><a:p><a:r><a:t>Title &amp; Intro</a:t></a:r></a:p><a:p><a:r><a:t>Course overview</a:t></a:r></a:p></p:spTree></p:sld>`,
    "ppt/slides/slide2.xml": `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:spTree><a:p><a:r><a:t>Hidden content</a:t></a:r></a:p></p:spTree></p:sld>`,
  });
}

describe("PowerPoint text extraction", () => {
  it("extracts visible slide text in order and excludes hidden-slide text", () => {
    const slides = extractPptxSlides(createPresentation());

    expect(slides).toEqual([
      {
        slide_number: 1,
        extracted_text: "Title & Intro\nCourse overview",
        is_visible: true,
      },
      { slide_number: 2, extracted_text: "", is_visible: false },
    ]);
  });

  it("rejects packages that contain DTD or entity declarations", () => {
    const pptx = createPresentation();
    const invalid = createZip({
      "ppt/presentation.xml": `<!DOCTYPE p:presentation [<!ENTITY x "x">]>`,
    });

    expect(() => extractPptxSlides(invalid)).toThrow("invalid_pptx");
    expect(() => extractPptxSlides(pptx.subarray(0, 30))).toThrow(
      "invalid_pptx",
    );
  });
});
