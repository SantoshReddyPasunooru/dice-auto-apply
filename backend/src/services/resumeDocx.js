import fs from 'node:fs';
import PizZip from 'pizzip';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Concatenate all <w:t> text nodes inside a <w:p> paragraph string.
function paragraphText(paraXml) {
  const texts = [];
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
  let m;
  while ((m = re.exec(paraXml)) !== null) {
    texts.push(m[1]);
  }
  return texts.join('');
}

// Replace all <w:r> runs in a paragraph with a single run containing newText.
// Keeps the paragraph opening tag (with all its Word attributes) and <w:pPr>
// (alignment, indent, spacing, numbering symbol) exactly as-is.
// Takes <w:rPr> (font, size, bold, italic, color) from the first existing run.
function patchParagraph(paraXml, newText) {
  const openMatch = paraXml.match(/^(<w:p(?:\s[^>]*)?>)/);
  const openTag = openMatch ? openMatch[1] : '<w:p>';

  const pPrMatch = paraXml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/);
  const pPr = pPrMatch ? pPrMatch[0] : '';

  const rPrMatch = paraXml.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
  const rPr = rPrMatch ? rPrMatch[0] : '';

  const escaped = escapeXml(newText);
  const run = `<w:r>${rPr}<w:t xml:space="preserve">${escaped}</w:t></w:r>`;
  return `${openTag}${pPr}${run}</w:p>`;
}

// Apply from→to changes to word/document.xml content.
// For each <w:p> whose concatenated <w:t> text matches a "from" value,
// replace runs with a single run containing the "to" text.
function patchDocumentXml(xml, changes) {
  if (!changes.length) return xml;

  const lookup = new Map(
    changes.map(({ from, to }) => [from.replace(/\s+/g, ' ').trim(), to]),
  );

  return xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (para) => {
    const text = paragraphText(para).replace(/\s+/g, ' ').trim();
    const replacement = lookup.get(text);
    return replacement !== undefined ? patchParagraph(para, replacement) : para;
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Copy a .docx file to outputPath and patch only the bullet paragraphs listed
 * in `changes` ({from, to} pairs).  Every <w:pPr> (paragraph alignment,
 * indent, spacing, numbering symbol) and every <w:rPr> (font, size, bold,
 * italic, color) from the first run is preserved.  The document looks
 * identical to the source except for the rewritten bullet text.
 */
export function patchDocxBullets(sourcePath, outputPath, changes) {
  const buf = fs.readFileSync(sourcePath);
  const zip = new PizZip(buf);
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) {
    fs.copyFileSync(sourcePath, outputPath);
    return;
  }
  const xml = xmlFile.asText();
  const patched = patchDocumentXml(xml, changes);
  zip.file('word/document.xml', patched);
  const out = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(outputPath, out);
}

// ---------------------------------------------------------------------------
// Plain-docx fallback (pdf / txt sources)
// ---------------------------------------------------------------------------

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const PKG_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const WORD_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

function textToDocumentXml(text) {
  const lines = String(text || '').split(/\r?\n/);
  const paragraphs = lines.map((line) => {
    if (!line.trim()) return '<w:p><w:r><w:t/></w:r></w:p>';
    return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '  <w:body>',
    ...paragraphs.map((p) => `    ${p}`),
    '    <w:sectPr/>',
    '  </w:body>',
    '</w:document>',
  ].join('\n');
}

/**
 * Build a plain unstyled .docx from plain text.
 * Used as fallback when the source resume is a pdf or txt file.
 */
export function buildPlainDocx(text, outputPath) {
  const zip = new PizZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', PKG_RELS);
  zip.file('word/_rels/document.xml.rels', WORD_RELS);
  zip.file('word/document.xml', textToDocumentXml(text));
  const out = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(outputPath, out);
}
