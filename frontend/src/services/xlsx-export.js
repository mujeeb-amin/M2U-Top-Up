const contentType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const encoder = new TextEncoder();
const zipDate = 33; // January 1, 1980 in the ZIP date format.
const utf8Flag = 0x0800;
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function zipEntry(name, contents, start) {
  const filename = encoder.encode(name);
  const data = encoder.encode(contents);
  const crc = crc32(data);
  const local = new Uint8Array(30 + filename.length);
  const header = new DataView(local.buffer);
  header.setUint32(0, 0x04034b50, true);
  header.setUint16(4, 20, true);
  header.setUint16(6, utf8Flag, true);
  header.setUint16(12, zipDate, true);
  header.setUint32(14, crc, true);
  header.setUint32(18, data.length, true);
  header.setUint32(22, data.length, true);
  header.setUint16(26, filename.length, true);
  local.set(filename, 30);

  const central = new Uint8Array(46 + filename.length);
  const directory = new DataView(central.buffer);
  directory.setUint32(0, 0x02014b50, true);
  directory.setUint16(4, 20, true);
  central.set(local.subarray(4, 28), 6);
  directory.setUint32(42, start, true);
  central.set(filename, 46);
  return { local, central, data };
}

function zip(files) {
  const entries = [];
  let centralOffset = 0;
  let centralSize = 0;
  for (const [name, contents] of files) {
    const entry = zipEntry(name, contents, centralOffset);
    entries.push(entry);
    centralOffset += entry.local.length + entry.data.length;
    centralSize += entry.central.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, centralOffset, true);
  return new Blob(
    [
      ...entries.flatMap(({ local, data }) => [local, data]),
      ...entries.map(({ central }) => central),
      end.buffer,
    ],
    { type: contentType },
  );
}

const entities = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function xmlText(value) {
  return Array.from(value, (character) => {
    const code = character.codePointAt(0);
    if (code < 32 && ![9, 10, 13].includes(code)) return '';
    if (
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    )
      return '';
    return entities[character] ?? character;
  }).join('');
}

function sheetTitle(title) {
  const name = title
    .replace(/[\\/!?*:[\]]/g, ' ')
    .slice(0, 31)
    .trim()
    .replace(/^'+|'+$/g, '');
  return xmlText(name) || 'Records';
}

function columnName(index) {
  let name = '';
  for (
    let number = index + 1;
    number > 0;
    number = Math.floor((number - 1) / 26)
  ) {
    name = String.fromCharCode(65 + ((number - 1) % 26)) + name;
  }
  return name;
}

function cellXml(value, address) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value))
    return `<c r="${address}"><v>${value}</v></c>`;
  if (typeof value === 'boolean')
    return `<c r="${address}" t="b"><v>${Number(value)}</v></c>`;
  // An explicit text cell preserves leading zeroes and prevents formula interpretation.
  const text = xmlText(
    String(value)
      .slice(0, 32767)
      .replace(/_x(?=[\da-f]{4}_)/gi, '_x005F_x'),
  );
  return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const sheets = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships =
  'http://schemas.openxmlformats.org/package/2006/relationships';

export function createXlsx({ sheetName = 'Records', headers, rows }) {
  if (headers.length > 16384 || rows.length > 1048575)
    throw new RangeError('Too many rows or columns for an Excel worksheet');
  const headings = headers.map((_, index) => columnName(index));
  const data = [headers, ...rows]
    .map((row, index) => {
      const rowNumber = index + 1;
      const cells = headings.map((heading, column) =>
        cellXml(row[column], heading + rowNumber),
      );
      return `<row r="${rowNumber}">${cells.join('')}</row>`;
    })
    .join('');

  return zip([
    [
      '[Content_Types].xml',
      `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${contentType}.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `${xml}<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `${xml}<workbook xmlns="${sheets}" xmlns:r="${relationships}"><sheets><sheet name="${sheetTitle(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${xml}<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${relationships}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    ],
    [
      'xl/worksheets/sheet1.xml',
      `${xml}<worksheet xmlns="${sheets}"><sheetData>${data}</sheetData></worksheet>`,
    ],
  ]);
}

export function downloadXlsx({ filename, ...workbook }) {
  const url = URL.createObjectURL(createXlsx(workbook));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
