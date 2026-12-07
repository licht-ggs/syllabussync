import { inflateRawSync } from "node:zlib";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 5_000;
const MAX_SLIDES = 200;
const MAX_XML_ENTRY_BYTES = 1024 * 1024;
const MAX_TOTAL_XML_BYTES = 6 * 1024 * 1024;
const MAX_XML_NODES = 100_000;
const MAX_XML_DEPTH = 128;
const PRESENTATION_NS =
  "http://schemas.openxmlformats.org/presentationml/2006/main";
const DRAWING_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const OFFICE_REL_NS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS =
  "http://schemas.openxmlformats.org/package/2006/relationships";

type ZipEntry = {
  name: string;
  rawName: Buffer;
  flags: number;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

type XmlAttribute = {
  name: string;
  localName: string;
  namespaceUri: string;
  value: string;
};

type XmlNode = {
  name: string;
  localName: string;
  namespaceUri: string;
  namespaceMap: Map<string, string>;
  attributes: XmlAttribute[];
  children: XmlNode[];
  text: string[];
};

export type ExtractedPptxSlide = {
  slide_number: number;
  extracted_text: string;
  is_visible: boolean;
};

const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let value = 0; value < table.length; value += 1) {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[value] = crc >>> 0;
  }
  return table;
})();

function invalidPptx(): never {
  throw new Error("invalid_pptx");
}

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = crc32Table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeZipName(data: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return invalidPptx();
  }
}

function readZipDirectory(data: Buffer) {
  const minimumEndOffset = Math.max(0, data.length - 22 - 0xffff);
  let endOffset = -1;

  for (let offset = data.length - 22; offset >= minimumEndOffset; offset -= 1) {
    if (
      data.readUInt32LE(offset) === 0x06054b50 &&
      offset + 22 + data.readUInt16LE(offset + 20) === data.length
    ) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) return invalidPptx();

  const diskNumber = data.readUInt16LE(endOffset + 4);
  const directoryDisk = data.readUInt16LE(endOffset + 6);
  const entriesOnDisk = data.readUInt16LE(endOffset + 8);
  const entryCount = data.readUInt16LE(endOffset + 10);
  const directorySize = data.readUInt32LE(endOffset + 12);
  const directoryOffset = data.readUInt32LE(endOffset + 16);

  if (
    diskNumber !== 0 ||
    directoryDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0 ||
    entryCount === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff ||
    entryCount > MAX_ARCHIVE_ENTRIES ||
    directoryOffset + directorySize !== endOffset
  ) {
    return invalidPptx();
  }

  const entries = new Map<string, ZipEntry>();
  let offset = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (
      offset + 46 > directoryOffset + directorySize ||
      data.readUInt32LE(offset) !== 0x02014b50
    ) {
      return invalidPptx();
    }

    const flags = data.readUInt16LE(offset + 8);
    const method = data.readUInt16LE(offset + 10);
    const crc = data.readUInt32LE(offset + 16);
    const compressedSize = data.readUInt32LE(offset + 20);
    const uncompressedSize = data.readUInt32LE(offset + 24);
    const filenameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const diskStart = data.readUInt16LE(offset + 34);
    const localHeaderOffset = data.readUInt32LE(offset + 42);
    const filenameStart = offset + 46;
    const nextOffset =
      filenameStart + filenameLength + extraLength + commentLength;

    if (
      !filenameLength ||
      nextOffset > directoryOffset + directorySize ||
      diskStart !== 0 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      return invalidPptx();
    }

    const rawName = data.subarray(
      filenameStart,
      filenameStart + filenameLength,
    );
    const name = decodeZipName(rawName);
    if (!name || name.includes("\0") || entries.has(name)) return invalidPptx();

    entries.set(name, {
      name,
      rawName,
      flags,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset = nextOffset;
  }

  if (offset !== directoryOffset + directorySize) return invalidPptx();
  return { entries, directoryOffset };
}

function extractZipEntry(
  data: Buffer,
  entry: ZipEntry,
  directoryOffset: number,
  maxOutputBytes: number,
) {
  if (
    entry.flags & 0x0001 ||
    entry.flags & 0x0040 ||
    entry.uncompressedSize > maxOutputBytes ||
    entry.localHeaderOffset + 30 > directoryOffset ||
    data.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50
  ) {
    return invalidPptx();
  }

  const localFlags = data.readUInt16LE(entry.localHeaderOffset + 6);
  const localMethod = data.readUInt16LE(entry.localHeaderOffset + 8);
  const localNameLength = data.readUInt16LE(entry.localHeaderOffset + 26);
  const localExtraLength = data.readUInt16LE(entry.localHeaderOffset + 28);
  const localNameStart = entry.localHeaderOffset + 30;
  const contentStart = localNameStart + localNameLength + localExtraLength;
  const contentEnd = contentStart + entry.compressedSize;

  if (
    localFlags !== entry.flags ||
    localMethod !== entry.method ||
    localNameLength !== entry.rawName.length ||
    !data
      .subarray(localNameStart, localNameStart + localNameLength)
      .equals(entry.rawName) ||
    contentStart > directoryOffset ||
    contentEnd > directoryOffset ||
    contentEnd < contentStart
  ) {
    return invalidPptx();
  }

  let output: Buffer;
  try {
    const compressed = data.subarray(contentStart, contentEnd);
    if (entry.method === 0) {
      output = compressed;
    } else if (entry.method === 8) {
      output = inflateRawSync(compressed, {
        maxOutputLength: maxOutputBytes,
      });
    } else {
      return invalidPptx();
    }
  } catch {
    return invalidPptx();
  }

  if (output.length !== entry.uncompressedSize || crc32(output) !== entry.crc) {
    return invalidPptx();
  }
  return output;
}

function decodeXmlEntities(value: string) {
  const validEntity = /&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g;
  if (value.replace(validEntity, "").includes("&")) return invalidPptx();

  return value.replace(validEntity, (entity) => {
    if (entity === "&amp;") return "&";
    if (entity === "&lt;") return "<";
    if (entity === "&gt;") return ">";
    if (entity === "&quot;") return '"';
    if (entity === "&apos;") return "'";

    const codePoint = entity.startsWith("&#x")
      ? Number.parseInt(entity.slice(3, -1), 16)
      : Number.parseInt(entity.slice(2, -1), 10);
    if (
      !Number.isInteger(codePoint) ||
      codePoint < 0 ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
      (codePoint < 0x20 && ![0x09, 0x0a, 0x0d].includes(codePoint))
    ) {
      return invalidPptx();
    }
    return String.fromCodePoint(codePoint);
  });
}

function splitQName(name: string) {
  const parts = name.split(":");
  if (
    parts.length > 2 ||
    parts.some((part) => !/^[A-Za-z_][\w.-]*$/.test(part))
  ) {
    return invalidPptx();
  }
  return {
    prefix: parts.length === 2 ? parts[0]! : "",
    localName: parts.at(-1)!,
  };
}

function findTagEnd(xml: string, start: number) {
  let quote = "";
  for (let index = start; index < xml.length; index += 1) {
    const character = xml[index]!;
    if (quote) {
      if (character === quote) quote = "";
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return invalidPptx();
}

function parseOpenTag(value: string) {
  let index = 0;
  const nameMatch = /^[A-Za-z_][\w.:-]*/.exec(value);
  if (!nameMatch) return invalidPptx();
  const name = nameMatch[0];
  index = name.length;
  const attributes: Array<{ name: string; value: string }> = [];
  const seen = new Set<string>();

  while (index < value.length) {
    while (/\s/.test(value[index] ?? "")) index += 1;
    if (index >= value.length) break;
    const attributeMatch = /^[A-Za-z_][\w.:-]*/.exec(value.slice(index));
    if (!attributeMatch) return invalidPptx();
    const attributeName = attributeMatch[0];
    if (seen.has(attributeName)) return invalidPptx();
    seen.add(attributeName);
    index += attributeName.length;
    while (/\s/.test(value[index] ?? "")) index += 1;
    if (value[index] !== "=") return invalidPptx();
    index += 1;
    while (/\s/.test(value[index] ?? "")) index += 1;
    const quote = value[index];
    if (quote !== '"' && quote !== "'") return invalidPptx();
    index += 1;
    const end = value.indexOf(quote, index);
    if (end < 0) return invalidPptx();
    attributes.push({
      name: attributeName,
      value: decodeXmlEntities(value.slice(index, end)),
    });
    index = end + 1;
  }

  return { name, attributes };
}

function parseXml(xml: string): XmlNode {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return invalidPptx();

  const rootHolder: XmlNode = {
    name: "",
    localName: "",
    namespaceUri: "",
    namespaceMap: new Map([["xml", "http://www.w3.org/XML/1998/namespace"]]),
    attributes: [],
    children: [],
    text: [],
  };
  const stack = [rootHolder];
  let root: XmlNode | null = null;
  let nodeCount = 0;
  let cursor = 0;

  while (cursor < xml.length) {
    const opening = xml.indexOf("<", cursor);
    if (opening < 0) {
      if (stack.length > 1)
        stack.at(-1)!.text.push(decodeXmlEntities(xml.slice(cursor)));
      else if (xml.slice(cursor).trim()) return invalidPptx();
      cursor = xml.length;
      break;
    }
    if (opening > cursor) {
      if (stack.length === 1 && xml.slice(cursor, opening).trim())
        return invalidPptx();
      if (stack.length > 1)
        stack.at(-1)!.text.push(decodeXmlEntities(xml.slice(cursor, opening)));
    }

    if (xml.startsWith("<!--", opening)) {
      const end = xml.indexOf("-->", opening + 4);
      if (end < 0 || xml.slice(opening + 4, end).includes("--"))
        return invalidPptx();
      cursor = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", opening)) {
      const end = xml.indexOf("]]>", opening + 9);
      if (end < 0 || stack.length === 1) return invalidPptx();
      stack.at(-1)!.text.push(xml.slice(opening + 9, end));
      cursor = end + 3;
      continue;
    }
    if (xml.startsWith("<?", opening)) {
      const end = xml.indexOf("?>", opening + 2);
      if (end < 0) return invalidPptx();
      cursor = end + 2;
      continue;
    }
    if (xml.startsWith("<!", opening)) return invalidPptx();

    const end = findTagEnd(xml, opening + 1);
    let token = xml.slice(opening + 1, end).trim();
    cursor = end + 1;
    if (token.startsWith("/")) {
      const closeName = token.slice(1).trim();
      if (!/^[A-Za-z_][\w.:-]*$/.test(closeName) || stack.length <= 1)
        return invalidPptx();
      if (stack.at(-1)!.name !== closeName) return invalidPptx();
      stack.pop();
      continue;
    }

    const selfClosing = token.endsWith("/");
    if (selfClosing) token = token.slice(0, -1).trimEnd();
    const parsedTag = parseOpenTag(token);
    const parent = stack.at(-1)!;
    const namespaceMap = new Map(parent.namespaceMap);
    for (const attribute of parsedTag.attributes) {
      if (attribute.name === "xmlns") {
        namespaceMap.set("", attribute.value);
      } else if (attribute.name.startsWith("xmlns:")) {
        namespaceMap.set(attribute.name.slice(6), attribute.value);
      }
    }

    const { prefix, localName } = splitQName(parsedTag.name);
    if (prefix && !namespaceMap.has(prefix)) return invalidPptx();
    const node: XmlNode = {
      name: parsedTag.name,
      localName,
      namespaceUri: namespaceMap.get(prefix) ?? "",
      namespaceMap,
      attributes: parsedTag.attributes.map((attribute) => {
        const attributeName = splitQName(attribute.name);
        const namespaceUri =
          attribute.name === "xmlns" || attributeName.prefix === "xmlns"
            ? "http://www.w3.org/2000/xmlns/"
            : attributeName.prefix
              ? namespaceMap.get(attributeName.prefix)
              : "";
        if (attributeName.prefix && !namespaceUri) return invalidPptx();
        return {
          name: attribute.name,
          localName: attributeName.localName,
          namespaceUri: namespaceUri ?? "",
          value: attribute.value,
        };
      }),
      children: [],
      text: [],
    };

    nodeCount += 1;
    if (nodeCount > MAX_XML_NODES || stack.length > MAX_XML_DEPTH)
      return invalidPptx();
    if (parent === rootHolder) {
      if (root) return invalidPptx();
      root = node;
    } else {
      parent.children.push(node);
    }
    if (!selfClosing) stack.push(node);
  }

  if (!root || stack.length !== 1) return invalidPptx();
  return root;
}

function descendants(node: XmlNode, localName: string, namespaceUri: string) {
  const result: XmlNode[] = [];
  const visit = (current: XmlNode) => {
    for (const child of current.children) {
      if (
        child.localName === localName &&
        child.namespaceUri === namespaceUri
      ) {
        result.push(child);
      }
      visit(child);
    }
  };
  visit(node);
  return result;
}

function attribute(node: XmlNode, localName: string, namespaceUri = "") {
  return node.attributes.find(
    (item) =>
      item.localName === localName && item.namespaceUri === namespaceUri,
  )?.value;
}

function nodeText(node: XmlNode): string {
  return `${node.text.join("")}${node.children.map(nodeText).join("")}`;
}

function normalizeSlideText(root: XmlNode) {
  return descendants(root, "p", DRAWING_NS)
    .map((paragraph) =>
      descendants(paragraph, "t", DRAWING_NS).map(nodeText).join("").trim(),
    )
    .filter(Boolean)
    .join("\n");
}

function resolveSlideTarget(target: string) {
  const rawParts = target.startsWith("/")
    ? target.slice(1).split("/")
    : `ppt/${target}`.split("/");
  const parts: string[] = [];
  for (const part of rawParts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return invalidPptx();
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const result = parts.join("/");
  if (!/^ppt\/slides\/[A-Za-z0-9_-]+\.xml$/.test(result)) return invalidPptx();
  return result;
}

export function extractPptxSlides(data: Buffer): ExtractedPptxSlide[] {
  if (
    data.length < 22 ||
    data.length > MAX_FILE_BYTES ||
    data.readUInt32LE(0) !== 0x04034b50
  ) {
    return invalidPptx();
  }

  try {
    const { entries, directoryOffset } = readZipDirectory(data);
    let totalXmlBytes = 0;
    const readXml = (name: string) => {
      const entry = entries.get(name);
      if (!entry || entry.uncompressedSize > MAX_XML_ENTRY_BYTES)
        return invalidPptx();
      totalXmlBytes += entry.uncompressedSize;
      if (totalXmlBytes > MAX_TOTAL_XML_BYTES) return invalidPptx();
      const bytes = extractZipEntry(
        data,
        entry,
        directoryOffset,
        MAX_XML_ENTRY_BYTES,
      );
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        return invalidPptx();
      }
    };

    const presentation = parseXml(readXml("ppt/presentation.xml"));
    const relationships = parseXml(readXml("ppt/_rels/presentation.xml.rels"));
    const relationTargets = new Map<string, string>();
    for (const relation of descendants(
      relationships,
      "Relationship",
      PACKAGE_REL_NS,
    )) {
      const id = attribute(relation, "Id");
      const target = attribute(relation, "Target");
      const targetMode = attribute(relation, "TargetMode");
      if (id && target && targetMode !== "External")
        relationTargets.set(id, resolveSlideTarget(target));
    }

    const slideIds = descendants(presentation, "sldId", PRESENTATION_NS);
    if (!slideIds.length || slideIds.length > MAX_SLIDES)
      throw new Error("unit_limit_exceeded");

    const slides: ExtractedPptxSlide[] = [];
    for (const [index, slideId] of slideIds.entries()) {
      const relationId = attribute(slideId, "id", OFFICE_REL_NS);
      const target = relationId ? relationTargets.get(relationId) : undefined;
      if (!target) return invalidPptx();
      const isVisible = !["0", "false"].includes(
        (attribute(slideId, "show") ?? "1").toLowerCase(),
      );
      const slide = parseXml(readXml(target));
      slides.push({
        slide_number: index + 1,
        extracted_text: isVisible ? normalizeSlideText(slide) : "",
        is_visible: isVisible,
      });
    }

    const totalTextBytes = slides.reduce(
      (total, slide) => total + Buffer.byteLength(slide.extracted_text, "utf8"),
      0,
    );
    if (totalTextBytes > 2 * 1024 * 1024)
      throw new Error("text_limit_exceeded");

    return slides;
  } catch (error) {
    if (
      error instanceof Error &&
      ["invalid_pptx", "unit_limit_exceeded", "text_limit_exceeded"].includes(
        error.message,
      )
    ) {
      throw error;
    }
    return invalidPptx();
  }
}
