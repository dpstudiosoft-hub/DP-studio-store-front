import type { Order } from '../src/lib/commerce';

function sanitizePdfAscii(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    // Replace Taka glyph & non-ASCII symbols cleanly for built-in Type1 PDF fonts
    .replace(/৳/g, 'BDT ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  return s;
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxLen: number): string[] {
  const clean = sanitizePdfAscii(text);
  if (clean.length <= maxLen) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w.slice(0, maxLen);
    } else if (current.length + 1 + w.length <= maxLen) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w.slice(0, maxLen);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fmtBdt(amount: number): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `BDT ${num.toLocaleString('en-US')}`;
}

function estimateTextWidth(text: string, size: number): number {
  return sanitizePdfAscii(text).length * size * 0.48;
}

const METHOD_DISPLAY: Record<string, string> = {
  cod: 'COD (Cash on Delivery)',
  bkash: 'bKash (Mobile Wallet)',
  nagad: 'Nagad (Mobile Wallet)',
  rocket: 'Rocket (DBBL)',
  card: 'Bank / Online Card',
};

export function buildOrderInvoicePdfBytes(
  order: Order,
  brand?: {
    brandName?: string;
    contactPhone?: string;
    contactEmail?: string;
    contactAddress?: string;
  }
): Uint8Array {
  const brandName = sanitizePdfAscii(brand?.brandName || 'DP FASHION').toUpperCase();
  const invoiceNumber = sanitizePdfAscii(order.invoiceNumber || `INV-${order.orderNumber}`);
  const orderNumber = sanitizePdfAscii(order.orderNumber);
  const orderDate = sanitizePdfAscii(
    order.createdAt ? new Date(order.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
  );

  const ops: string[] = [];
  // Page A4 = 595 x 842
  // 1. Warm cream parchment background
  ops.push(`0.980 0.965 0.925 rg 0 0 595 842 re f`);

  // 2. Outer & inner antique-gold border frame
  ops.push(`0.70 0.57 0.31 RG 1.1 w 24 24 547 794 re S`);
  ops.push(`0.78 0.67 0.44 RG 0.55 w 30 30 535 782 re S`);

  // 3. Subtle corner filigree arcs (top-right and bottom-left)
  ops.push(`0.83 0.75 0.56 RG 0.7 w`);
  ops.push(`560 806 m 515 804 494 786 488 760 c S`);
  ops.push(`560 806 m 558 762 540 742 514 736 c S`);
  ops.push(`548 794 m 530 780 524 764 526 746 c S`);
  ops.push(`35 36 m 80 38 101 56 107 82 c S`);
  ops.push(`35 36 m 37 80 55 100 81 106 c S`);
  ops.push(`47 48 m 65 62 71 78 69 96 c S`);

  // Fonts:
  // /F1 = Helvetica, /F2 = Helvetica-Bold, /F3 = Times-Roman, /F4 = Times-Bold
  const drawText = (
    text: string,
    x: number,
    yPos: number,
    opts?: { font?: 'F1' | 'F2' | 'F3' | 'F4'; size?: number; r?: number; g?: number; b?: number }
  ) => {
    const font = opts?.font || 'F1';
    const size = opts?.size || 10;
    const r = opts?.r ?? 0.14;
    const g = opts?.g ?? 0.13;
    const b = opts?.b ?? 0.11;
    const safe = escapePdfLiteral(sanitizePdfAscii(text));
    ops.push(`BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x.toFixed(1)} ${yPos.toFixed(1)} Tm (${safe}) Tj ET`);
  };

  const drawCentered = (
    text: string,
    yPos: number,
    opts?: { font?: 'F1' | 'F2' | 'F3' | 'F4'; size?: number; r?: number; g?: number; b?: number }
  ) => {
    const size = opts?.size || 10;
    const w = estimateTextWidth(text, size);
    const x = Math.max(44, (595 - w) / 2);
    drawText(text, x, yPos, opts);
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width = 0.65,
    rgb: [number, number, number] = [0.76, 0.65, 0.42]
  ) => {
    ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // 4. Centered DP Heritage Crest emblem at top
  drawCentered('DP FASHION', 782, { font: 'F4', size: 8.5, r: 0.56, g: 0.42, b: 0.16 });
  // Stylized faceted 'd' + 'p' crest shapes in vector
  ops.push(`0.71 0.24 0.20 rg 276 742 18 22 re f`);
  ops.push(`0.12 0.48 0.38 rg 276 742 10 9 re f`);
  ops.push(`0.980 0.965 0.925 rg 281 748 8 8 re f`);
  ops.push(`0.12 0.29 0.39 rg 299 737 18 22 re f`);
  ops.push(`0.83 0.62 0.24 rg 307 750 10 9 re f`);
  ops.push(`0.980 0.965 0.925 rg 304 745 8 8 re f`);
  // Gold filigree wreath strokes under emblem
  drawLine(258, 732, 337, 732, 0.9, [0.72, 0.57, 0.28]);
  drawLine(275, 728, 320, 728, 0.6, [0.78, 0.66, 0.42]);

  // 5. Large Centered Gold Serif Title & Subtitle
  drawCentered(brandName, 696, { font: 'F3', size: 22, r: 0.62, g: 0.48, b: 0.23 });
  drawCentered('OFFICIAL COMMERCIAL INVOICE', 678, { font: 'F2', size: 9.5, r: 0.17, g: 0.15, b: 0.13 });

  // 6. Centered Metadata Bar: INVOICE # | ORDER # | DATE
  const metaString = `INVOICE #: ${invoiceNumber}   |   ORDER #: ${orderNumber}   |   DATE: ${orderDate}`;
  drawCentered(metaString, 646, { font: 'F2', size: 9, r: 0.16, g: 0.15, b: 0.13 });

  // 7. Two-Column Info Blocks: BILL & SHIP TO | PAYMENT & FULFILLMENT
  let y = 610;
  drawText('BILL & SHIP TO', 54, y, { font: 'F2', size: 9.5, r: 0.16, g: 0.15, b: 0.13 });
  drawText('PAYMENT & FULFILLMENT', 318, y, { font: 'F2', size: 9.5, r: 0.16, g: 0.15, b: 0.13 });
  drawLine(54, y - 5, 286, y - 5, 0.6, [0.78, 0.67, 0.44]);
  drawLine(318, y - 5, 541, y - 5, 0.6, [0.78, 0.67, 0.44]);

  y -= 20;
  drawText(order.customerName || 'Valued Guest', 54, y, { font: 'F3', size: 10.5 });
  drawText(`Order Status: ${String(order.status || 'pending').toUpperCase()}`, 318, y, { font: 'F3', size: 10.5 });
  y -= 15;

  drawText(`Phone: ${order.customerPhone || '-'}`, 54, y, { font: 'F3', size: 10 });
  const methodDisplay = METHOD_DISPLAY[order.paymentMethod] || String(order.paymentMethod || 'cod').toUpperCase();
  drawText(`Method: ${methodDisplay}`, 318, y, { font: 'F3', size: 10 });
  y -= 15;

  if (order.customerEmail) {
    drawText(`Email: ${order.customerEmail}`, 54, y, { font: 'F3', size: 10 });
  }
  drawText(
    `Verification: ${String(order.paymentVerificationStatus || 'pending_cod').replace(/_/g, ' ').toUpperCase()}`,
    318,
    y,
    { font: 'F3', size: 10 }
  );
  y -= 15;

  const addrLines = wrapLine(`${order.address}, ${order.city} (${order.shippingZone === 'dhaka' ? 'dhaka' : 'outside dhaka'})`, 40);
  for (let i = 0; i < addrLines.length; i += 1) {
    drawText(addrLines[i], 54, y, { font: 'F3', size: 10 });
    if (i === 0 && (order.paymentTxId || order.paymentReference)) {
      drawText(`Ref / TrxID: ${order.paymentTxId || order.paymentReference}`, 318, y, { font: 'F3', size: 10 });
    }
    y -= 15;
  }

  // 8. Bordered Table with Tinted Header & Vertical Dividers
  y -= 12;
  const tableTop = y + 12;
  const headerBottom = y - 10;

  // Tinted warm champagne header fill
  ops.push(`0.937 0.906 0.824 rg 54 ${headerBottom} 487 22 re f`);
  drawLine(54, tableTop, 541, tableTop, 0.8, [0.70, 0.57, 0.31]);
  drawLine(54, headerBottom, 541, headerBottom, 0.8, [0.70, 0.57, 0.31]);

  drawText('ITEM & VARIATION', 62, y - 3, { font: 'F2', size: 8.5, r: 0.16, g: 0.15, b: 0.13 });
  drawText('SKU', 258, y - 3, { font: 'F2', size: 8.5, r: 0.16, g: 0.15, b: 0.13 });
  drawText('QTY', 352, y - 3, { font: 'F2', size: 8.5, r: 0.16, g: 0.15, b: 0.13 });
  drawText('UNIT', 398, y - 3, { font: 'F2', size: 8.5, r: 0.16, g: 0.15, b: 0.13 });
  drawText('TOTAL', 480, y - 3, { font: 'F2', size: 8.5, r: 0.16, g: 0.15, b: 0.13 });

  y = headerBottom - 16;

  const items = Array.isArray(order.items) ? order.items : [];
  for (const item of items.slice(0, 14)) {
    const titleBase = `${item.titleEn || item.titleBn || 'Boutique Item'}${item.variantLabel ? ` (${item.variantLabel})` : ''}`;
    const titleLines = wrapLine(titleBase, 34);
    const metaParts = [
      item.color ? `Color: ${item.color}` : '',
      item.size ? `Size: ${item.size}` : '',
    ].filter(Boolean);

    drawText(titleLines[0] || 'Boutique Item', 62, y, { font: 'F3', size: 9.5 });
    drawText(String(item.sku || '-').slice(0, 16), 258, y, { font: 'F3', size: 9 });
    drawText(String(item.quantity || 1), 359, y, { font: 'F3', size: 9.5 });
    drawText(fmtBdt(item.unitPriceBDT), 398, y, { font: 'F3', size: 9.5 });
    drawText(fmtBdt(item.unitPriceBDT * item.quantity), 478, y, { font: 'F4', size: 9.5 });
    y -= 13;

    if (titleLines[1]) {
      drawText(titleLines[1], 62, y, { font: 'F3', size: 9.5 });
      y -= 13;
    }
    if (metaParts.length > 0) {
      drawText(metaParts.join('  |  ').slice(0, 42), 62, y, { font: 'F3', size: 9, r: 0.34, g: 0.30, b: 0.25 });
      y -= 13;
    }
    y -= 5;
    if (y < 185) break;
  }

  const tableBottom = y;
  drawLine(54, tableBottom, 541, tableBottom, 0.8, [0.70, 0.57, 0.31]);
  // Vertical column dividers across header & body
  for (const colX of [250, 342, 388, 466]) {
    drawLine(colX, tableBottom, colX, tableTop, 0.45, [0.80, 0.70, 0.48]);
  }

  // 9. Right-aligned Totals Block
  y = tableBottom - 24;
  const labelX = 352;
  const valX = 468;

  drawText('Subtotal:', labelX, y, { font: 'F3', size: 10 });
  drawText(fmtBdt(order.subtotalBDT), valX, y, { font: 'F3', size: 10 });
  y -= 16;

  if (order.discountBDT && order.discountBDT > 0) {
    drawText(`Discount${order.promoCode ? ` (${order.promoCode})` : ''}:`, labelX, y, { font: 'F3', size: 10, r: 0.12, g: 0.48, b: 0.38 });
    drawText(`-${fmtBdt(order.discountBDT)}`, valX, y, { font: 'F3', size: 10, r: 0.12, g: 0.48, b: 0.38 });
    y -= 16;
  }

  drawText('Delivery Charge:', labelX, y, { font: 'F3', size: 10 });
  drawText(order.deliveryFeeBDT === 0 ? 'Complimentary' : fmtBdt(order.deliveryFeeBDT), valX, y, { font: 'F3', size: 10 });
  y -= 14;

  drawLine(328, y, 541, y, 0.75, [0.62, 0.48, 0.23]);
  y -= 18;
  drawText('GRAND TOTAL:', 332, y, { font: 'F2', size: 10.5 });
  drawText(fmtBdt(order.totalBDT), 456, y, { font: 'F4', size: 13, r: 0.62, g: 0.48, b: 0.23 });
  y -= 24;

  if (order.notes) {
    drawText(`Customer Note: ${String(order.notes).slice(0, 75)}`, 54, y, { font: 'F3', size: 8.8, r: 0.34, g: 0.30, b: 0.25 });
  }

  // 10. Centered Flourish & Footer
  drawLine(140, 88, 265, 88, 0.6, [0.78, 0.67, 0.44]);
  drawLine(330, 88, 455, 88, 0.6, [0.78, 0.67, 0.44]);
  drawCentered('~ * ~', 84, { font: 'F4', size: 10, r: 0.62, g: 0.48, b: 0.23 });

  drawCentered('Thank you for choosing DP Fashion New Digital Point.', 68, {
    font: 'F3',
    size: 9.5,
    r: 0.17,
    g: 0.15,
    b: 0.13,
  });

  const footerLine = [
    brand?.brandName || 'DP Fashion',
    brand?.contactPhone || '+880 1700-000000',
    brand?.contactEmail || 'hello@dpfashion.example',
  ]
    .filter(Boolean)
    .join('  |  ');
  drawCentered(footerLine, 53, { font: 'F1', size: 8.5, r: 0.30, g: 0.27, b: 0.23 });

  const streamContent = ops.join('\n');
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >> /Contents 8 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n',
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n',
    `8 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefStart = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return encoder.encode(pdf);
}
