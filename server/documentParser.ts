import zlib from 'zlib';

export interface LocalDocumentExtractResult {
  extractedText: string;
  detectedName: string;
  detectedTitle: string;
}

const OFFICE_AND_TEXT_EXTENSIONS = new Set([
  'docx',
  'doc',
  'rtf',
  'odt',
  'html',
  'htm',
  'txt',
  'md',
  'csv',
  'json',
]);

export function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase().trim() : '';
}

export function isLocalParsableDocument(fileName: string, mimeType: string): boolean {
  const ext = getExtension(fileName);
  if (OFFICE_AND_TEXT_EXTENSIONS.has(ext)) return true;
  const m = mimeType.toLowerCase();
  return (
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    m === 'application/msword' ||
    m === 'application/rtf' ||
    m === 'text/rtf' ||
    m === 'application/vnd.oasis.opendocument.text' ||
    m === 'text/html' ||
    m === 'text/plain' ||
    m === 'text/markdown' ||
    m === 'text/csv' ||
    m === 'application/json'
  );
}

/** Strips RTF formatting commands and groups into readable plain text. */
export function stripRtfToText(rtf: string): string {
  const out = rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    // Remove ignorable destinations and known RTF header/metadata groups only (never the root {\rtf1...} body)
    .replace(
      /\{\\\*[^}]*\}|\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|listtable|listoverridetable|generator|themedata|colorschememapping)[^}]*\}/gi,
      ' '
    )
    // Decode \'xx hex escapes
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    // Remove remaining RTF control words
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    // Remove braces
    .replace(/[{}]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out;
}

/** Strips HTML tags and decodes common HTML entities into clean text. */
export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Extracts text from an .odt (ZIP containing content.xml) using Node's built-in zlib. */
export function extractTextFromOdtBuffer(buffer: Buffer): string {
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    // Local file header signature 0x04034b50
    if (buffer.readUInt32LE(offset) !== 0x04034b50) {
      offset++;
      continue;
    }
    const compressionMethod = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const fileNameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > buffer.length) break;
    const entryName = buffer.toString('utf8', nameStart, nameEnd);
    const dataStart = nameEnd + extraLen;
    const dataEnd = compressedSize > 0 ? dataStart + compressedSize : buffer.length;

    if (entryName === 'content.xml' && dataStart < buffer.length) {
      const slice = buffer.subarray(dataStart, Math.min(dataEnd, buffer.length));
      const xmlBuf = compressionMethod === 8 ? zlib.inflateRawSync(slice) : slice;
      const xml = xmlBuf.toString('utf8');
      return xml
        .replace(/<text:line-break\s*\/>/g, '\n')
        .replace(/<\/text:(p|h|list-item)>/g, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    offset = compressedSize > 0 ? dataEnd : nameEnd + extraLen;
  }
  return '';
}

/** Extracts readable text from legacy Word 97-2003 binary .doc files (or disguised RTF/HTML .doc files). */
export function extractTextFromLegacyDocBuffer(buffer: Buffer): string {
  const head = buffer.subarray(0, 64).toString('latin1').trim();
  if (head.startsWith('{\\rtf')) {
    return stripRtfToText(buffer.toString('latin1'));
  }
  if (/^<(?:!doctype|html|xml)/i.test(head)) {
    return stripHtmlToText(buffer.toString('utf8'));
  }
  // Check if file is actually a DOCX zipped file misnamed .doc
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) {
    return '';
  }

  // Extract printable ASCII / Latin-1 runs (common in .doc streams)
  const latin = buffer.toString('latin1');
  const asciiMatches = latin.match(/[A-Za-z0-9][A-Za-z0-9 ,.;:()@/_+\-#%&'"?!\n\r\t]{18,}/g) ?? [];
  const filteredAscii = asciiMatches
    .map((s) => s.replace(/\r/g, '\n').trim())
    .filter(
      (s) =>
        !/Microsoft Word|Root Entry|WordDocument|SummaryInformation|Normal\.dot|Times New Roman|Calibri|Cambria|Heading \d/i.test(
          s
        ) && /[A-Za-z]{3,}/.test(s)
    );

  // Also extract UTF-16LE runs (Word Unicode text streams)
  const utf16 = buffer.toString('utf16le');
  const utf16Matches = utf16.match(/[A-Za-z0-9][A-Za-z0-9 ,.;:()@/_+\-#%&'"?!\n\r\t]{18,}/g) ?? [];
  const filteredUtf16 = utf16Matches
    .map((s) => s.replace(/\r/g, '\n').trim())
    .filter(
      (s) =>
        !/Microsoft Word|Root Entry|WordDocument|SummaryInformation|Normal\.dot|Times New Roman|Calibri|Cambria/i.test(
          s
        ) && /[A-Za-z]{3,}/.test(s)
    );

  const combined = (filteredUtf16.join('\n').length > filteredAscii.join('\n').length
    ? filteredUtf16
    : filteredAscii
  )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return combined;
}

/** Fast local PDF text-layer extractor for standard digital PDFs (returns '' for scanned image PDFs so Gemini OCR runs). */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  if (!raw.startsWith('%PDF')) return '';

  const chunks: string[] = [];

  const extractPdfOperators = (streamText: string) => {
    // Match TJ arrays like [(Hello) -20 ( World)] TJ
    const tjArrayRegex = /\[((?:[^\]\\]|\\.)*)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tjArrayRegex.exec(streamText)) !== null) {
      const inner = m[1];
      const strParts: string[] = [];
      const litRegex = /\(((?:[^()\\]|\\.)*)\)/g;
      let lm: RegExpExecArray | null;
      while ((lm = litRegex.exec(inner)) !== null) {
        strParts.push(
          lm[1]
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '')
            .replace(/\\t/g, ' ')
            .replace(/\\([()\\])/g, '$1')
        );
      }
      if (strParts.length > 0) chunks.push(strParts.join(''));
    }

    // Match single Tj strings like (John Doe) Tj
    const tjSingleRegex = /\(((?:[^()\\]|\\.)*)\)\s*Tj/g;
    while ((m = tjSingleRegex.exec(streamText)) !== null) {
      const decoded = m[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1');
      if (decoded.trim()) chunks.push(decoded);
    }
  };

  // Scan uncompressed streams & FlateDecode streams
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;
  while ((match = streamRegex.exec(raw)) !== null && streamCount < 60) {
    streamCount++;
    const streamLatin = match[1];
    if (streamLatin.length === 0 || streamLatin.length > 2 * 1024 * 1024) continue;
    const streamBuf = Buffer.from(streamLatin, 'latin1');

    // Attempt zlib inflate first (standard FlateDecode PDFs)
    let textContent = '';
    try {
      textContent = zlib.inflateSync(streamBuf).toString('latin1');
    } catch {
      textContent = streamLatin;
    }

    if (textContent.includes('Tj') || textContent.includes('TJ')) {
      extractPdfOperators(textContent);
    }
  }

  // Also check top-level uncompressed content if no stream operators matched
  if (chunks.length === 0 && (raw.includes('Tj') || raw.includes('TJ'))) {
    extractPdfOperators(raw);
  }

  const cleaned = chunks
    .join('\n')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Require real alphabetic words so binary garbage or image-only PDFs return '' and trigger Gemini Vision OCR
  const wordCount = (cleaned.match(/[A-Za-z]{2,}/g) ?? []).length;
  return wordCount >= 8 ? cleaned : '';
}

function guessHeadingMetadata(
  text: string,
  kind: 'resume' | 'job_description'
): { detectedName: string; detectedTitle: string } {
  const firstLines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#*\-\s]+/, '').trim())
    .filter((l) => l.length >= 3 && l.length <= 80);

  const topLine = firstLines[0] || '';
  if (!topLine) return { detectedName: '', detectedTitle: '' };

  if (kind === 'job_description') {
    const titleLine =
      firstLines.find((l) =>
        /(engineer|developer|designer|manager|analyst|architect|scientist|lead|director|specialist|coordinator|intern|consultant|product|marketing|sales)/i.test(
          l
        )
      ) || topLine;
    return {
      detectedName: '',
      detectedTitle: titleLine.replace(/^(job title|role|position)\s*:\s*/i, '').trim(),
    };
  }

  // Resume candidate name heuristic: 2-4 title-case words without email/digits
  const nameLine = firstLines.find(
    (l) =>
      !/[@\d|]/.test(l) &&
      !/^(resume|curriculum vitae|cv|summary|profile|experience|education|skills)$/i.test(l) &&
      l.split(/\s+/).length >= 2 &&
      l.split(/\s+/).length <= 4
  );

  return {
    detectedName: nameLine || '',
    detectedTitle: '',
  };
}

export async function extractOfficeOrTextDocument(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  kind: 'resume' | 'job_description'
): Promise<LocalDocumentExtractResult> {
  const ext = getExtension(fileName);
  const m = mimeType.toLowerCase();
  let extractedText = '';

  const isZipHeader = buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50;

  if (
    ext === 'docx' ||
    m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    (ext === 'doc' && isZipHeader)
  ) {
    const mammothMod = await import('mammoth');
    const mammothLib = mammothMod.default ?? mammothMod;
    const res = await mammothLib.extractRawText({ buffer });
    extractedText = (res.value || '').trim();
  } else if (ext === 'doc' || m === 'application/msword') {
    extractedText = extractTextFromLegacyDocBuffer(buffer);
  } else if (ext === 'rtf' || m === 'application/rtf' || m === 'text/rtf') {
    extractedText = stripRtfToText(buffer.toString('utf8'));
  } else if (ext === 'odt' || m === 'application/vnd.oasis.opendocument.text') {
    extractedText = extractTextFromOdtBuffer(buffer);
  } else if (ext === 'html' || ext === 'htm' || m === 'text/html') {
    extractedText = stripHtmlToText(buffer.toString('utf8'));
  } else if (ext === 'pdf' || m === 'application/pdf') {
    extractedText = extractTextFromPdfBuffer(buffer);
  } else {
    extractedText = buffer.toString('utf8').trim();
  }

  const meta = guessHeadingMetadata(extractedText, kind);
  return {
    extractedText,
    detectedName: meta.detectedName,
    detectedTitle: meta.detectedTitle,
  };
}
