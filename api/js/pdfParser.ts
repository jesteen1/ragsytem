import zlib from "node:zlib";

/**
 * Pure Node.js PDF Text Extractor & Binary Garbage Sanitizer.
 * Decompresses `/FlateDecode` zlib streams, parses `beginbfchar`/`beginbfrange` ToUnicode CMaps,
 * extracts text from `BT ... ET` (`Tj`, `TJ`, `'`, `"`) operators, and strips any raw PDF binary syntax.
 */

export function isBinaryPdfGarbage(text: string): boolean {
  if (!text) return true;
  if (text.startsWith("%PDF-")) return true;
  if (
    text.includes("endstream") &&
    text.includes("endobj") &&
    (text.includes("/FlateDecode") || text.includes("/Type /Page"))
  ) {
    return true;
  }
  // Check ratio of non-printable / control characters
  let weirdChars = 0;
  const sample = text.slice(0, 1000);
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (
      (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
      code === 0xfffd ||
      (code >= 0x80 && code <= 0x9f)
    ) {
      weirdChars++;
    }
  }
  return sample.length > 20 && weirdChars / sample.length > 0.12;
}

export function cleanExtractedText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\0/g, " ")
    // Remove control characters except newline/tab
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFFFD]/g, " ")
    // Remove residual PDF dictionary syntax if any leaked
    .replace(/<<\/[^>]+>>/g, " ")
    .replace(/\b\d+\s+0\s+obj\b/g, " ")
    .replace(/\b(endobj|endstream|xref|trailer|startxref)\b/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodePdfLiteralString(str: string): string {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) {
      const next = str[++i];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === "b") out += "\b";
      else if (next === "f") out += "\f";
      else if (next === "(" || next === ")" || next === "\\") out += next;
      else if (next >= "0" && next <= "7") {
        let oct = next;
        if (i + 1 < str.length && str[i + 1] >= "0" && str[i + 1] <= "7") oct += str[++i];
        if (i + 1 < str.length && str[i + 1] >= "0" && str[i + 1] <= "7") oct += str[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += next;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodeHexToken(hexStr: string, cmap: Map<number, string>): string {
  const cleanHex = hexStr.replace(/[^0-9a-fA-F]/g, "");
  if (!cleanHex) return "";

  // Check UTF-16BE BOM
  if (cleanHex.toUpperCase().startsWith("FEFF") && cleanHex.length % 4 === 0) {
    let out = "";
    for (let i = 4; i < cleanHex.length; i += 4) {
      const code = parseInt(cleanHex.slice(i, i + 4), 16);
      if (code >= 32) out += String.fromCharCode(code);
    }
    return out;
  }

  // Try 4-hex-digit (2-byte) CMap lookup if CMap has entries
  if (cmap.size > 0 && cleanHex.length % 4 === 0) {
    let out = "";
    let matched = 0;
    for (let i = 0; i < cleanHex.length; i += 4) {
      const code = parseInt(cleanHex.slice(i, i + 4), 16);
      const mapped = cmap.get(code);
      if (mapped) {
        out += mapped;
        matched++;
      } else if (code >= 32 && code < 127) {
        out += String.fromCharCode(code);
      }
    }
    if (matched > 0) return out;
  }

  // Try 2-hex-digit (1-byte) CMap or ASCII lookup
  let out = "";
  for (let i = 0; i < cleanHex.length; i += 2) {
    const code = parseInt(cleanHex.slice(i, i + 2), 16);
    const mapped = cmap.get(code);
    if (mapped) {
      out += mapped;
    } else if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function parseToUnicodeCmap(streamText: string, cmap: Map<number, string>) {
  // Parse beginbfchar ... endbfchar
  const bfCharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let match: RegExpExecArray | null;
  while ((match = bfCharRegex.exec(streamText)) !== null) {
    const block = match[1];
    const lineRegex = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let lineMatch: RegExpExecArray | null;
    while ((lineMatch = lineRegex.exec(block)) !== null) {
      const srcCode = parseInt(lineMatch[1], 16);
      const dstHex = lineMatch[2];
      let dstStr = "";
      for (let i = 0; i < dstHex.length; i += 4) {
        const cp = parseInt(dstHex.slice(i, i + 4), 16);
        if (!isNaN(cp) && cp > 0) dstStr += String.fromCharCode(cp);
      }
      if (dstStr) cmap.set(srcCode, dstStr);
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfRangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((match = bfRangeRegex.exec(streamText)) !== null) {
    const block = match[1];
    const rangeRegex = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rangeRegex.exec(block)) !== null) {
      const startCode = parseInt(rMatch[1], 16);
      const endCode = parseInt(rMatch[2], 16);
      const targetStart = parseInt(rMatch[3], 16);
      if (endCode >= startCode && endCode - startCode < 1024) {
        for (let c = startCode; c <= endCode; c++) {
          const cp = targetStart + (c - startCode);
          if (cp >= 32) {
            cmap.set(c, String.fromCharCode(cp));
          }
        }
      }
    }
  }
}

export function extractTextFromPdfBuffer(pdfBuffer: Buffer): string {
  const rawLatin1 = pdfBuffer.toString("latin1");
  const decompressedStreams: string[] = [];
  const cmap = new Map<number, string>();

  // 1. Find all stream ... endstream blocks and decompress FlateDecode streams
  let searchPos = 0;
  while (searchPos < rawLatin1.length) {
    const streamIdx = rawLatin1.indexOf("stream", searchPos);
    if (streamIdx === -1) break;

    // Make sure it's not "endstream"
    if (streamIdx >= 3 && rawLatin1.slice(streamIdx - 3, streamIdx) === "end") {
      searchPos = streamIdx + 6;
      continue;
    }

    let dataStart = streamIdx + 6;
    if (rawLatin1[dataStart] === "\r" && rawLatin1[dataStart + 1] === "\n") {
      dataStart += 2;
    } else if (rawLatin1[dataStart] === "\n" || rawLatin1[dataStart] === "\r") {
      dataStart += 1;
    }

    const endStreamIdx = rawLatin1.indexOf("endstream", dataStart);
    if (endStreamIdx === -1) break;

    let dataEnd = endStreamIdx;
    if (rawLatin1[dataEnd - 2] === "\r" && rawLatin1[dataEnd - 1] === "\n") {
      dataEnd -= 2;
    } else if (rawLatin1[dataEnd - 1] === "\n" || rawLatin1[dataEnd - 1] === "\r") {
      dataEnd -= 1;
    }

    const sliceBuf = pdfBuffer.subarray(dataStart, dataEnd);
    searchPos = endStreamIdx + 9;

    // Try decompressing with zlib
    let decodedStream: string | null = null;
    try {
      decodedStream = zlib.inflateSync(sliceBuf).toString("latin1");
    } catch {
      try {
        decodedStream = zlib.inflateRawSync(sliceBuf).toString("latin1");
      } catch {
        // Uncompressed stream
        const asText = sliceBuf.toString("latin1");
        if (asText.includes("BT") || asText.includes("beginbfchar")) {
          decodedStream = asText;
        }
      }
    }

    if (decodedStream) {
      if (
        decodedStream.includes("beginbfchar") ||
        decodedStream.includes("beginbfrange")
      ) {
        parseToUnicodeCmap(decodedStream, cmap);
      }
      if (decodedStream.includes("BT") && decodedStream.includes("ET")) {
        decompressedStreams.push(decodedStream);
      }
    }
  }

  // 2. Extract text from BT ... ET blocks across all decompressed content streams
  const extractedParagraphs: string[] = [];

  for (const stream of decompressedStreams) {
    const btEtRegex = /\bBT\b([\s\S]*?)\bET\b/g;
    let btMatch: RegExpExecArray | null;

    while ((btMatch = btEtRegex.exec(stream)) !== null) {
      const block = btMatch[1];
      let blockText = "";

      // Match TJ arrays `[ ... ] TJ`, literal strings `( ... ) Tj`, or hex strings `< ... > Tj`
      const tokenRegex =
        /\[([\s\S]*?)\]\s*TJ|\((?:\\.|[^\\)])*\)\s*(?:Tj|'|")|<([0-9a-fA-F]+)>\s*Tj|\b(T\*|TD|Td)\b/g;
      let tok: RegExpExecArray | null;

      while ((tok = tokenRegex.exec(block)) !== null) {
        if (tok[1] !== undefined) {
          // Inside [ ... ] TJ array
          const arrContent = tok[1];
          const subRegex = /\((?:\\.|[^\\)])*\)|<([0-9a-fA-F]+)>|(-?\d+(?:\.\d+)?)/g;
          let sub: RegExpExecArray | null;
          while ((sub = subRegex.exec(arrContent)) !== null) {
            const full = sub[0];
            if (full.startsWith("(") && full.endsWith(")")) {
              blockText += decodePdfLiteralString(full.slice(1, -1));
            } else if (sub[1] !== undefined) {
              blockText += decodeHexToken(sub[1], cmap);
            } else if (sub[2] !== undefined) {
              const kern = parseFloat(sub[2]);
              if (kern < -120 && !blockText.endsWith(" ")) {
                blockText += " ";
              }
            }
          }
        } else if (tok[2] !== undefined) {
          blockText += decodeHexToken(tok[2], cmap);
        } else if (tok[3] !== undefined) {
          if (!blockText.endsWith(" ") && !blockText.endsWith("\n")) {
            blockText += " ";
          }
        } else {
          // ( ... ) Tj
          const parenEnd = tok[0].lastIndexOf(")");
          if (parenEnd > 0) {
            blockText += decodePdfLiteralString(tok[0].slice(1, parenEnd));
          }
        }
      }

      const cleanedBlock = cleanExtractedText(blockText);
      if (cleanedBlock.length > 1) {
        extractedParagraphs.push(cleanedBlock);
      }
    }
  }

  const finalJoined = cleanExtractedText(extractedParagraphs.join("\n"));
  if (finalJoined.length >= 20 && !isBinaryPdfGarbage(finalJoined)) {
    return finalJoined;
  }

  // Fallback: scan for readable ASCII sentences in the raw buffer if uncompressed
  const asciiMatches =
    rawLatin1
      .match(/[A-Za-z0-9][A-Za-z0-9 ,.;:'"?!()\-/%$@#&+\n]{25,}/g)
      ?.filter(
        (line) =>
          !line.includes("endstream") &&
          !line.includes("endobj") &&
          !line.includes("/Filter") &&
          !line.includes("/Type") &&
          !line.includes("FlateDecode")
      ) || [];

  return cleanExtractedText(asciiMatches.join("\n"));
}
