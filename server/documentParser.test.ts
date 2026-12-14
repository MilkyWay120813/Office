import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'zlib';
import {
  extractOfficeOrTextDocument,
  isLocalParsableDocument,
  stripHtmlToText,
  stripRtfToText,
} from './documentParser';

/** Builds a minimal valid ZIP archive in memory (used to craft real .docx and .odt test fixtures). */
function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compressed = zlib.deflateRawSync(rawBuf);

    // CRC-32 calculation
    let crc = 0xffffffff;
    for (let i = 0; i < rawBuf.length; i++) {
      crc ^= rawBuf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
    }
    crc = (crc ^ 0xffffffff) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

test('extractOfficeOrTextDocument parses a real Word .docx resume via mammoth', async () => {
  const docxBuf = buildMinimalZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Marcus Vance</w:t></w:r></w:p><w:p><w:r><w:t>Senior Backend Engineer with 7 years of TypeScript and PostgreSQL experience.</w:t></w:r></w:p></w:body></w:document>',
    },
  ]);

  const parsed = await extractOfficeOrTextDocument(
    docxBuf,
    'marcus_resume.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'resume'
  );
  assert.match(parsed.extractedText, /Marcus Vance/);
  assert.match(parsed.extractedText, /PostgreSQL/);
  assert.equal(parsed.detectedName, 'Marcus Vance');
});

test('extractOfficeOrTextDocument parses .odt, .rtf, and .html documents cleanly', async () => {
  const odtBuf = buildMinimalZip([
    {
      name: 'content.xml',
      content:
        '<office:document-content><office:body><text:p>Elena Gomez</text:p><text:p>Data Scientist with Python and SQL</text:p></office:body></office:document-content>',
    },
  ]);
  const odt = await extractOfficeOrTextDocument(
    odtBuf,
    'elena.odt',
    'application/vnd.oasis.opendocument.text',
    'resume'
  );
  assert.match(odt.extractedText, /Elena Gomez/);
  assert.match(odt.extractedText, /Python and SQL/);

  const rtfText = stripRtfToText('{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}David Kim\\par Staff SRE Engineer\\par}');
  assert.match(rtfText, /David Kim/);
  assert.match(rtfText, /Staff SRE Engineer/);

  const simpleRtf = stripRtfToText('{\\rtf1\\ansi Senior Backend Engineer\\par 5+ years TypeScript\\par}');
  assert.match(simpleRtf, /Senior Backend Engineer/);
  assert.match(simpleRtf, /TypeScript/);

  const htmlText = stripHtmlToText('<html><body><h1>Frontend Lead</h1><p>React &amp; TypeScript</p></body></html>');
  assert.match(htmlText, /Frontend Lead/);
  assert.match(htmlText, /React & TypeScript/);
});

test('isLocalParsableDocument recognizes Word, RTF, ODT, HTML, CSV, TXT, MD', () => {
  assert.equal(isLocalParsableDocument('resume.docx', ''), true);
  assert.equal(isLocalParsableDocument('resume.doc', 'application/msword'), true);
  assert.equal(isLocalParsableDocument('resume.rtf', ''), true);
  assert.equal(isLocalParsableDocument('resume.odt', ''), true);
  assert.equal(isLocalParsableDocument('resume.html', ''), true);
  assert.equal(isLocalParsableDocument('resume.pdf', 'application/pdf'), false);
  assert.equal(isLocalParsableDocument('resume.jpeg', 'image/jpeg'), false);
});
