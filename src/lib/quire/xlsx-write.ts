// A small .xlsx writer for the blank file generator (owner, 2026-12-11: "a blank document with the
// right header and formatting"). It writes plain text cells, a styled and frozen heading row,
// column widths, a filter, drop-down lists and length limits, and hidden sheets. Files are stored
// without compression: blank files are small, and every spreadsheet app reads stored zips.

export type XlsxValidation =
  /** A fixed list of choices, or a range such as `Places!$A$2:$A$2000`. */
  | { column: number; list: readonly string[] | string; strict?: boolean; prompt?: string }
  | { column: number; maxLength: number };
export type XlsxSheet = {
  name: string;
  /** Rows of text; with `header`, row 1 is styled, frozen and filtered. */
  rows: readonly (readonly string[])[];
  header?: boolean;
  widths?: readonly number[];
  validations?: readonly XlsxValidation[];
  /** Rows (counted from 1) styled as a title or as bold labels. */
  titleRows?: readonly number[];
  boldColumn?: number;
  /** Long text wraps in these columns. */
  wrapColumns?: readonly number[];
  hidden?: boolean;
  /** How far down lists and limits reach. */
  dataRows?: number;
};

const esc = (s: string) =>
  s
    // XML 1.0 has no place for most control characters.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
/** 0 → A, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1,
    out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

// Styles: 0 plain · 1 heading · 2 title · 3 wrapped · 4 bold label.
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFEEE0C4"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF3B3227"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3B3227"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function sheetXml(s: XlsxSheet): string {
  const width = Math.max(1, ...s.rows.map((r) => r.length), s.widths?.length ?? 0);
  const last = columnName(width - 1);
  const style = (r: number, c: number) =>
    s.header && r === 0 ? 1 : s.titleRows?.includes(r + 1) ? 2 : s.boldColumn === c && s.rows[r]![c] ? 4 : s.wrapColumns?.includes(c) ? 3 : 0;
  const rows = s.rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => (v ? `<c r="${columnName(c)}${r + 1}" s="${style(r, c)}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : ""))
        .join("");
      return `<row r="${r + 1}"${s.header && r === 0 ? ' ht="30" customHeight="1"' : ""}>${cells}</row>`;
    })
    .join("");
  const cols = s.widths?.length
    ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${s.wrapColumns?.includes(i) ? ' style="3"' : ""}/>`).join("")}</cols>`
    : "";
  const view = s.header
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
  const end = s.dataRows ?? 2000;
  const checks = (s.validations ?? []).map((v) => {
    const ref = `${columnName(v.column)}2:${columnName(v.column)}${end}`;
    if ("maxLength" in v)
      return `<dataValidation type="textLength" operator="lessThanOrEqual" allowBlank="1" showErrorMessage="1" errorTitle="Too long" error="${esc(`At most ${v.maxLength.toLocaleString("en-US")} characters.`)}" sqref="${ref}"><formula1>${v.maxLength}</formula1></dataValidation>`;
    const formula = typeof v.list === "string" ? v.list : `"${v.list.join(",")}"`;
    const strict = v.strict ?? true;
    return `<dataValidation type="list" allowBlank="1"${strict ? ' showErrorMessage="1" errorTitle="Not on the list" error="Choose a value from the list."' : ' errorStyle="information" showErrorMessage="1" error="Not in the list yet. Check the spelling."'}${v.prompt ? ` showInputMessage="1" prompt="${esc(v.prompt.slice(0, 250))}"` : ""} sqref="${ref}"><formula1>${esc(formula)}</formula1></dataValidation>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${view}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData>${s.header ? `<autoFilter ref="A1:${last}1"/>` : ""}${checks.length ? `<dataValidations count="${checks.length}">${checks.join("")}</dataValidations>` : ""}</worksheet>`;
}

/** The .xlsx bytes for these sheets, in order (the first visible sheet opens first). */
export function writeXlsx(sheets: readonly XlsxSheet[]): Uint8Array {
  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.hidden ? ' state="veryHidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets>${
        sheets.some((s) => s.header)
          ? `<definedNames>${sheets
              .map((s, i) => (s.header ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(s.name.slice(0, 31))}'!$A$1:$${columnName(Math.max(1, s.rows[0]?.length ?? 1) - 1)}$1</definedName>` : ""))
              .join("")}</definedNames>`
          : ""
      }</workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)] as [string, string]),
  ];
  return storedZip(files.map(([name, text]) => [name, new TextEncoder().encode(text)]));
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of stored (uncompressed) files. */
export function storedZip(files: readonly (readonly [string, Uint8Array])[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = new TextEncoder().encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + n.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true); // 1980-01-01
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, n.length, true);
    local.set(n, 30);
    const c = new Uint8Array(46 + n.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, n.length, true);
    cv.setUint32(42, offset, true);
    c.set(n, 46);
    parts.push(local, data);
    central.push(c);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
