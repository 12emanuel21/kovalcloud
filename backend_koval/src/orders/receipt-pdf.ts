import { receiptMoney, type Receipt } from './receipt';

/**
 * Comprobante PDF sin dependencias: un PDF 1.4 de texto en Courier (monoespaciada, como la tirilla
 * térmica), de 80 mm de ancho y el alto que necesite el pedido. Courier y Courier-Bold son fuentes
 * estándar de PDF (no se incrustan) y con WinAnsiEncoding muestran tildes, ñ, ¿ y ¡.
 */

const MM = 72 / 25.4;
const PAGE_WIDTH = 80 * MM;
const MARGIN = 5 * MM;
const FONT_SIZE = 8;
const LINE_HEIGHT = 10.5;
/** Courier: cada carácter mide 0,6 em */
export const RECEIPT_COLUMNS = Math.floor((PAGE_WIDTH - 2 * MARGIN) / (FONT_SIZE * 0.6));

interface PdfLine {
  text: string;
  bold?: boolean;
}

/** Caracteres de WinAnsi fuera de Latin-1 (guiones, viñetas y comillas tipográficas) */
const WIN_ANSI_EXTRA: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
};

/** Texto -> bytes WinAnsi para una cadena PDF: escapa \ ( ) y descarta lo que no existe (emojis) */
export function winAnsiBytes(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text.normalize('NFC')) {
    const code = char.codePointAt(0)!;
    const byte = WIN_ANSI_EXTRA[char] ?? (code >= 0x20 && code <= 0xff && !(code >= 0x7f && code <= 0x9f) ? code : null);
    if (byte === null) continue;
    if (byte === 0x5c || byte === 0x28 || byte === 0x29) bytes.push(0x5c);
    bytes.push(byte);
  }
  return bytes;
}

/** Quita emojis y espacios repetidos (la tirilla solo lleva texto) */
const clean = (text: string) =>
  text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .trim();

/** Parte un texto en renglones de `width` caracteres (sin cortar palabras si se puede) */
export function wrap(text: string, width = RECEIPT_COLUMNS): string[] {
  const lines: string[] = [];
  for (const paragraph of clean(text).split(/\n/)) {
    let current = '';
    for (const word of paragraph.split(' ').filter(Boolean)) {
      if (!current) current = word;
      else if (current.length + 1 + word.length <= width) current += ` ${word}`;
      else {
        lines.push(current);
        current = word;
      }
      while (current.length > width) {
        lines.push(current.slice(0, width));
        current = current.slice(width);
      }
    }
    lines.push(current);
  }
  return lines;
}

const center = (text: string, width = RECEIPT_COLUMNS) => {
  const value = text.slice(0, width);
  return ' '.repeat(Math.max(0, Math.floor((width - value.length) / 2))) + value;
};

/** "Domicilio ............ $5.000" */
const leftRight = (left: string, right: string, width = RECEIPT_COLUMNS) => {
  const space = width - left.length - right.length;
  return space >= 1 ? `${left}${' '.repeat(space)}${right}` : `${left.slice(0, Math.max(0, width - right.length - 1))} ${right}`;
};

const rule = (width = RECEIPT_COLUMNS) => '-'.repeat(width);

/** "Sede Norte"; si la sede ya se llama "Sede 2", no repite la palabra */
export const branchLabel = (name: string) => (/^sede\b/i.test(clean(name)) ? clean(name) : `Sede ${clean(name)}`);

/** Renglones del ticket: los mismos datos que la vista de impresión */
export function receiptLines(receipt: Receipt): PdfLine[] {
  const lines: PdfLine[] = [];
  const add = (text: string, bold = false) => lines.push({ text, bold });
  const addWrapped = (text: string, bold = false) => wrap(text).forEach((line) => add(line, bold));

  wrap(receipt.restaurantName).forEach((line) => add(center(line), true));
  if (receipt.branchName) add(center(branchLabel(receipt.branchName)));
  if (receipt.address) wrap(receipt.address).forEach((line) => add(center(line)));
  if (receipt.restaurantPhone) add(center(`Tel. ${receipt.restaurantPhone}`));
  add(rule());
  add(center(`PEDIDO ${receipt.number}`), true);
  add(center(receipt.dateLabel));
  add(center([receipt.orderTypeLabel, receipt.channelLabel].filter(Boolean).join(' · ')));
  add(rule());
  addWrapped(`Cliente: ${receipt.customerName}`);
  if (receipt.customerPhone) add(`Tel: ${receipt.customerPhone}`);
  if (receipt.tableNumber) add(`Mesa: ${receipt.tableNumber}`, true);
  if (receipt.deliveryAddress) addWrapped(`Dirección: ${receipt.deliveryAddress}`);
  add(rule());
  for (const item of receipt.items) {
    const label = `${item.quantity}x ${clean(item.name)}`;
    if (item.subtotal === null) addWrapped(label, true);
    else {
      const amount = receiptMoney(item.subtotal);
      const [first, ...rest] = wrap(label, RECEIPT_COLUMNS - amount.length - 1);
      add(leftRight(first, amount));
      rest.forEach((line) => add(line));
    }
  }
  if (receipt.notes) {
    add(rule());
    add('NOTAS:', true);
    addWrapped(receipt.notes);
  }
  add(rule());
  if (receipt.subtotal !== null) add(leftRight('Subtotal', receiptMoney(receipt.subtotal)));
  if (receipt.deliveryFeeLabel) add(leftRight('Domicilio', receipt.deliveryFeeLabel));
  if (receipt.total !== null) add(leftRight('TOTAL', receiptMoney(receipt.total)), true);
  addWrapped(`Pago: ${receipt.paymentLabel}`);
  add(rule());
  wrap(receipt.footer).forEach((line) => add(center(line)));
  return lines;
}

/** PDF del comprobante (Buffer listo para descargar) */
export function renderReceiptPdf(receipt: Receipt): Buffer {
  const lines = receiptLines(receipt);
  const height = Math.ceil(2 * MARGIN + lines.length * LINE_HEIGHT);
  const content: number[] = [];
  const push = (text: string) => content.push(...Buffer.from(text, 'latin1'));
  lines.forEach((line, index) => {
    const y = height - MARGIN - FONT_SIZE - index * LINE_HEIGHT;
    push(`BT /${line.bold ? 'F2' : 'F1'} ${FONT_SIZE} Tf ${MARGIN.toFixed(2)} ${y.toFixed(2)} Td (`);
    content.push(...winAnsiBytes(line.text));
    push(') Tj ET\n');
  });

  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'latin1'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${height}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
      'latin1',
    ),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), Buffer.from(content), Buffer.from('\nendstream', 'latin1')]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>', 'latin1'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>', 'latin1'),
    Buffer.from(`<< /Title (${String.fromCharCode(...winAnsiBytes(`Comprobante ${receipt.number}`))}) /Producer (KovalCloud) >>`, 'latin1'),
  ];

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(chunk);
    length += chunk.length;
  });
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>`,
    'startxref',
    String(length),
    '%%EOF',
  ].join('\n');
  parts.push(Buffer.from(`${xref}\n`, 'latin1'));
  return Buffer.concat(parts);
}
