import { formatDualCalendarTimestamp } from '../src/lib/banglaDate';
import type { Order } from '../src/lib/commerce';
import {
  DP_CREST_LOGO_HEIGHT,
  DP_CREST_LOGO_WIDTH,
  getDpCrestLogoJpegBytes,
} from './dpCrestLogoBytes';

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

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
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
  const dualDate = formatDualCalendarTimestamp(order.createdAt || new Date());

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

  // 4. Centered DP Fashion exact original crest logo (1:1 native ratio, JPEG XObject /Im1)
  const logoSizePt = 58;
  const logoX = (595 - logoSizePt) / 2;
  const logoY = 738;
  ops.push(`q ${logoSizePt} 0 0 ${logoSizePt} ${logoX.toFixed(1)} ${logoY.toFixed(1)} cm /Im1 Do Q`);
  // Delicate antique gold divider beneath crest logo
  drawLine(258, 730, 337, 730, 0.9, [0.72, 0.57, 0.28]);
  drawLine(275, 726, 320, 726, 0.6, [0.78, 0.66, 0.42]);

  // 5. Large Centered Gold Serif Title & Subtitle
  drawCentered(brandName, 697, { font: 'F3', size: 22, r: 0.62, g: 0.48, b: 0.23 });
  drawCentered('OFFICIAL COMMERCIAL INVOICE', 680, { font: 'F2', size: 9.5, r: 0.17, g: 0.15, b: 0.13 });

  // 6. Dual-Calendar Metadata Strip: Invoice #, Order #, Gregorian + Revised 2019 Bangla + BST Time
  ops.push(`0.945 0.918 0.851 rg 54 632 487 34 re f`);
  drawLine(54, 666, 541, 666, 0.55, [0.78, 0.67, 0.44]);
  drawLine(54, 632, 541, 632, 0.55, [0.78, 0.67, 0.44]);
  drawCentered(
    `INVOICE #: ${invoiceNumber}   |   ORDER #: ${orderNumber}`,
    653,
    { font: 'F2', size: 8.6, r: 0.16, g: 0.15, b: 0.13 }
  );
  drawCentered(
    `${dualDate.gregorianDateEn}   |   ${dualDate.bangla.formattedEn}   |   ${dualDate.dhakaTimeEn} (Asia/Dhaka)`,
    639,
    { font: 'F3', size: 8.2, r: 0.30, g: 0.24, b: 0.16 }
  );

  // 7. Two-Column Info Blocks: BILL & SHIP TO | PAYMENT & FULFILLMENT
  let y = 608;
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

  const zoneLabel =
    order.shippingZone === 'dhaka'
      ? 'dhaka'
      : order.shippingZone === 'sub_dhaka'
        ? 'sub dhaka'
        : 'outside dhaka';
  const addrLines = wrapLine(`${order.address}, ${order.city} (${zoneLabel})`, 40);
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
    if (y < 215) break;
  }

  const tableBottom = y;
  drawLine(54, tableBottom, 541, tableBottom, 0.8, [0.70, 0.57, 0.31]);
  // Vertical column dividers across header & body
  for (const colX of [250, 342, 388, 466]) {
    drawLine(colX, tableBottom, colX, tableTop, 0.45, [0.80, 0.70, 0.48]);
  }

  // 9. Right-aligned Totals Block with Split Discounts (Category / Promo / Loyalty / Total + Cap notice)
  y = tableBottom - 22;
  const labelX = 326;
  const valX = 468;

  drawText('Subtotal:', labelX, y, { font: 'F3', size: 9.8 });
  drawText(fmtBdt(order.subtotalBDT), valX, y, { font: 'F3', size: 9.8 });
  y -= 15;

  const categoryDisc = Math.max(0, Math.round(Number(order.categoryDiscountBDT ?? 0)));
  const promoDisc = Math.max(0, Math.round(Number(order.promoDiscountBDT ?? 0)));
  const loyaltyDisc = Math.max(0, Math.round(Number(order.loyaltyDiscountBDT ?? 0)));
  const loyaltyPct = Math.max(0, Math.round(Number(order.loyaltyDiscountPercent ?? 0)));
  const totalDisc = Math.max(
    0,
    Math.round(Number(order.discountBDT ?? categoryDisc + promoDisc + loyaltyDisc))
  );
  const hasSplitDiscounts = categoryDisc > 0 || promoDisc > 0 || loyaltyDisc > 0;

  if (hasSplitDiscounts) {
    if (categoryDisc > 0) {
      drawText('Category Discount:', labelX, y, { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 });
      drawText(`-${fmtBdt(categoryDisc)}`, valX, y, { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 });
      y -= 14;
    }
    if (promoDisc > 0) {
      drawText(
        `Promo Discount${order.promoCode ? ` (${order.promoCode})` : ''}:`,
        labelX,
        y,
        { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 }
      );
      drawText(`-${fmtBdt(promoDisc)}`, valX, y, { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 });
      y -= 14;
    }
    if (loyaltyDisc > 0) {
      drawText(
        `Loyalty Reward (${loyaltyPct > 0 ? `${loyaltyPct}%` : 'Member'}):`,
        labelX,
        y,
        { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 }
      );
      drawText(`-${fmtBdt(loyaltyDisc)}`, valX, y, { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 });
      y -= 14;
    }
    const capSuffix = order.discountCapApplied ? ' (Max Cap Applied)' : '';
    drawText(`Total Discount${capSuffix}:`, labelX, y, { font: 'F2', size: 9.3, r: 0.12, g: 0.42, b: 0.33 });
    drawText(`-${fmtBdt(totalDisc)}`, valX, y, { font: 'F2', size: 9.5, r: 0.12, g: 0.42, b: 0.33 });
    y -= 15;
  } else if (totalDisc > 0) {
    const capSuffix = order.discountCapApplied ? ' (Max Cap Applied)' : '';
    drawText(
      `Total Discount${order.promoCode ? ` (${order.promoCode})` : ''}${capSuffix}:`,
      labelX,
      y,
      { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 }
    );
    drawText(`-${fmtBdt(totalDisc)}`, valX, y, { font: 'F3', size: 9.5, r: 0.12, g: 0.48, b: 0.38 });
    y -= 15;
  }

  drawText('Delivery Charge:', labelX, y, { font: 'F3', size: 9.8 });
  drawText(order.deliveryFeeBDT === 0 ? 'Complimentary' : fmtBdt(order.deliveryFeeBDT), valX, y, { font: 'F3', size: 9.8 });
  y -= 14;

  drawLine(322, y, 541, y, 0.75, [0.62, 0.48, 0.23]);
  y -= 18;
  drawText('GRAND TOTAL:', 326, y, { font: 'F2', size: 10.5 });
  drawText(fmtBdt(order.totalBDT), 456, y, { font: 'F4', size: 13, r: 0.62, g: 0.48, b: 0.23 });
  y -= 22;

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
  const logoBytes = getDpCrestLogoJpegBytes();

  const headerBytes = encoder.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const objectChunks: Uint8Array[] = [
    encoder.encode('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
    encoder.encode('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
    encoder.encode(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> /XObject << /Im1 9 0 R >> >> /Contents 8 0 R >>\nendobj\n'
    ),
    encoder.encode('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'),
    encoder.encode('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'),
    encoder.encode('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n'),
    encoder.encode('7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n'),
    encoder.encode(`8 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`),
    concatUint8Arrays([
      encoder.encode(
        `9 0 obj\n<< /Type /XObject /Subtype /Image /Width ${DP_CREST_LOGO_WIDTH} /Height ${DP_CREST_LOGO_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`
      ),
      logoBytes,
      encoder.encode('\nendstream\nendobj\n'),
    ]),
  ];

  const parts: Uint8Array[] = [headerBytes];
  const offsets: number[] = [0];
  let byteCursor = headerBytes.length;

  for (const objChunk of objectChunks) {
    offsets.push(byteCursor);
    parts.push(objChunk);
    byteCursor += objChunk.length;
  }

  let xref = `xref\n0 ${objectChunks.length + 1}\n`;
  xref += '0000000000 65535 f \n';
  for (let i = 1; i <= objectChunks.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objectChunks.length + 1} /Root 1 0 R >>\nstartxref\n${byteCursor}\n%%EOF\n`;
  parts.push(encoder.encode(xref));

  return concatUint8Arrays(parts);
}
