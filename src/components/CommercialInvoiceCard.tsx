import { formatBDT, type Language, type Order } from '../lib/commerce';

interface CommercialInvoiceCardProps {
  order: Order;
  lang: Language;
  brand?: {
    brandName?: string;
    tagline?: string;
    contactPhone?: string;
    contactEmail?: string;
    contactAddress?: string;
  };
  className?: string;
}

const METHOD_LABEL: Record<string, string> = {
  cod: 'COD (Cash on Delivery)',
  bkash: 'bKash (Mobile Wallet)',
  nagad: 'Nagad (Mobile Wallet)',
  rocket: 'Rocket (DBBL)',
  card: 'Bank / Online Card',
};

function GoldCornerFiligree({ position }: { position: 'top-right' | 'bottom-left' }) {
  const isTopRight = position === 'top-right';
  return (
    <svg
      viewBox="0 0 180 180"
      aria-hidden="true"
      className={`pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 opacity-30 ${
        isTopRight ? 'top-2 right-2' : 'bottom-2 left-2 rotate-180'
      }`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M168 12C132 14 102 28 84 54C71 73 74 96 92 103C107 109 120 96 116 83C112 72 99 71 94 79"
        stroke="#B69450"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M168 12C166 48 152 78 126 96C107 109 84 106 77 88C71 73 84 60 97 64C108 68 109 81 101 86"
        stroke="#B69450"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M158 24C144 38 136 58 138 78M156 22C142 36 122 44 102 42"
        stroke="#C5A664"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      <path
        d="M126 24C120 33 114 38 105 40C112 45 117 51 119 60C125 51 131 46 140 44C133 39 128 33 126 24Z"
        stroke="#B69450"
        strokeWidth="1.1"
        fill="#E9DAB6"
        fillOpacity="0.45"
      />
      <circle cx="152" cy="18" r="2.2" fill="#B69450" />
      <circle cx="162" cy="28" r="2.2" fill="#B69450" />
      <circle cx="96" cy="20" r="1.8" fill="#C5A664" />
      <circle cx="160" cy="84" r="1.8" fill="#C5A664" />
    </svg>
  );
}

function CrestEmblem() {
  return (
    <svg
      viewBox="0 0 180 124"
      className="w-28 h-20 sm:w-32 sm:h-22 mx-auto"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="invGoldGrad" x1="20" y1="10" x2="160" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8E6C2A" />
          <stop offset="50%" stopColor="#C8A559" />
          <stop offset="100%" stopColor="#876626" />
        </linearGradient>
      </defs>

      {/* Ornamental curved header banner */}
      <text
        x="90"
        y="22"
        textAnchor="middle"
        fill="#8E6C2A"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2.4"
        fontFamily="Georgia, 'Playfair Display', serif"
      >
        DP FASHION
      </text>

      {/* Delicate filigree side wings & dots */}
      <path
        d="M36 58C24 54 20 42 29 36C36 31 44 37 40 44"
        stroke="url(#invGoldGrad)"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M144 58C156 54 160 42 151 36C144 31 136 37 140 44"
        stroke="url(#invGoldGrad)"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="34" cy="68" r="1.8" fill="#B59149" />
      <circle cx="146" cy="68" r="1.8" fill="#B59149" />

      {/* Center DP faceted heritage mark */}
      <path
        d="M84 30C87.5 30 90 32.8 90 36.2V64C90 74.8 81.2 83.5 70.5 83.5C59.8 83.5 51 74.8 51 64C51 53.2 59.8 44.5 70.5 44.5C75.2 44.5 79.5 46.2 82.9 49V36.2C82.9 32.8 84 30 84 30Z"
        fill="#B63D32"
        stroke="#8E6C2A"
        strokeWidth="1.2"
      />
      <polygon points="69,46 87,51 77,60" fill="#D49E3C" opacity="0.9" />
      <polygon points="52,65 65,78 56,79" fill="#1F7A60" opacity="0.92" />
      <circle cx="70.5" cy="64" r="8.2" fill="#FAF6EC" stroke="#8E6C2A" strokeWidth="1" />

      <path
        d="M90 59.5C90 48.7 98.8 40 109.5 40C120.2 40 129 48.7 129 59.5C129 70.3 120.2 79 109.5 79C104.8 79 100.5 77.3 97.1 74.5V86.5C97.1 90 94.2 92.8 90.8 92.8H90V59.5Z"
        fill="#1E4B63"
        stroke="#8E6C2A"
        strokeWidth="1.2"
      />
      <polygon points="109,40.5 127,53 116,58.5" fill="#D49E3C" opacity="0.88" />
      <polygon points="99,73 119,69 112,79" fill="#1F7A60" opacity="0.9" />
      <circle cx="109.5" cy="59.5" r="8.2" fill="#FAF6EC" stroke="#8E6C2A" strokeWidth="1" />
      <circle cx="109.5" cy="59.5" r="4" fill="#1E4B63" />

      {/* Bottom ornate floral wreath */}
      <path
        d="M90 96C84 103 74 108 61 106C68 113 79 114 90 109C101 114 112 113 119 106C106 108 96 103 90 96Z"
        fill="url(#invGoldGrad)"
      />
      <path
        d="M54 102C44 101 38 95 43 89C47 85 55 88 53 94"
        stroke="url(#invGoldGrad)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M126 102C136 101 142 95 137 89C133 85 125 88 127 94"
        stroke="url(#invGoldGrad)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Permanent DP Fashion Official Commercial Invoice layout matching the approved
 * cream parchment & antique-gold double-bordered design.
 */
export function CommercialInvoiceCard({
  order,
  lang,
  brand,
  className = '',
}: CommercialInvoiceCardProps) {
  const brandName = brand?.brandName || 'DP FASHION';
  const tagline = brand?.tagline || 'New Digital Point';
  const invoiceNumber = order.invoiceNumber || `INV-${order.orderNumber}`;
  const orderDate = order.createdAt
    ? new Date(order.createdAt).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const contactPhone = brand?.contactPhone || '+880 1700-000000';
  const contactEmail = brand?.contactEmail || 'hello@dpfashion.example';

  const verificationLabel = String(order.paymentVerificationStatus || 'pending_cod')
    .replace(/_/g, ' ')
    .toUpperCase();
  const methodDisplay = METHOD_LABEL[order.paymentMethod] || String(order.paymentMethod).toUpperCase();

  return (
    <div
      className={`dp-invoice-print-target relative bg-[#FAF6EC] text-[#23201B] p-3 sm:p-5 rounded-sm shadow-lg max-w-[790px] mx-auto font-serif ${className}`}
    >
      {/* Outer Antique Gold Border */}
      <div className="relative border border-[#B2914F] p-1 sm:p-1.5 bg-[#FAF6EC] overflow-hidden">
        <GoldCornerFiligree position="top-right" />
        <GoldCornerFiligree position="bottom-left" />

        {/* Inner Double Hairline Gold Frame */}
        <div className="relative border border-[#C7AB71]/80 px-4 py-6 sm:px-9 sm:py-8 space-y-6">
          {/* Top Centered Crest + Brand Wordmark */}
          <header className="text-center space-y-1.5 pt-1">
            <CrestEmblem />
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[0.12em] text-[#9D7B3B] uppercase">
              {brandName}
            </h2>
            <p className="font-sans-ui text-[11px] sm:text-xs tracking-[0.22em] text-[#2B2720] font-semibold uppercase">
              OFFICIAL COMMERCIAL INVOICE
            </p>
          </header>

          {/* Centered Metadata Bar */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 py-2.5 text-[11px] sm:text-xs text-[#26221C] font-sans-ui">
            <span>
              <strong className="font-semibold tracking-wider">INVOICE #:</strong>{' '}
              <span className="font-mono-num">{invoiceNumber}</span>
            </span>
            <span className="hidden sm:inline text-[#B2914F]">|</span>
            <span>
              <strong className="font-semibold tracking-wider">ORDER #:</strong>{' '}
              <span className="font-mono-num">{order.orderNumber}</span>
            </span>
            <span className="hidden sm:inline text-[#B2914F]">|</span>
            <span>
              <strong className="font-semibold tracking-wider">DATE:</strong>{' '}
              <span className="font-mono-num">{orderDate}</span>
            </span>
          </div>

          {/* 2-Column Bill & Ship + Payment & Fulfillment */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1 text-xs leading-relaxed">
            <div className="space-y-1.5">
              <div className="font-sans-ui text-[11px] font-bold uppercase tracking-[0.14em] text-[#26221C] pb-1.5 border-b border-[#C7AB71]">
                BILL &amp; SHIP TO
              </div>
              <div className="pt-1 space-y-0.5 text-[#2C2822]">
                <div className="font-semibold text-[13px]">{order.customerName}</div>
                <div>
                  Phone: <span className="font-mono-num">{order.customerPhone}</span>
                </div>
                {order.customerEmail && <div>Email: {order.customerEmail}</div>}
                <div>
                  {order.address}, {order.city} ({order.shippingZone === 'dhaka' ? 'dhaka' : 'outside dhaka'})
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-sans-ui text-[11px] font-bold uppercase tracking-[0.14em] text-[#26221C] pb-1.5 border-b border-[#C7AB71]">
                PAYMENT &amp; FULFILLMENT
              </div>
              <div className="pt-1 space-y-0.5 text-[#2C2822]">
                <div>
                  Order Status:{' '}
                  <span className="font-semibold uppercase">{order.status || 'pending'}</span>
                </div>
                <div>Method: {methodDisplay}</div>
                <div>Verification: {verificationLabel}</div>
                {(order.paymentTxId || order.paymentReference) && (
                  <div className="font-mono-num text-[11px]">
                    Ref / TrxID: {order.paymentTxId || order.paymentReference}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bordered Luxury Table with Vertical Column Dividers */}
          <div className="overflow-x-auto border-y border-[#B2914F]/85">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#EFE7D2] border-b border-[#B2914F]/85 font-sans-ui text-[11px] uppercase tracking-wider text-[#26221C] divide-x divide-[#C7AB71]/55">
                  <th className="text-left px-3 py-2.5 font-semibold">ITEM &amp; VARIATION</th>
                  <th className="text-left px-3 py-2.5 font-semibold">SKU</th>
                  <th className="text-center px-3 py-2.5 font-semibold">QTY</th>
                  <th className="text-right px-3 py-2.5 font-semibold">UNIT</th>
                  <th className="text-right px-3 py-2.5 font-semibold">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C7AB71]/45">
                {order.items.map((item, idx) => (
                  <tr key={idx} className="divide-x divide-[#C7AB71]/55 align-top">
                    <td className="px-3 py-3 text-[#23201B]">
                      <div className="font-medium leading-snug">
                        {lang === 'bn' ? item.titleBn || item.titleEn : item.titleEn || item.titleBn}
                        {item.variantLabel ? ` (${item.variantLabel})` : ''}
                      </div>
                      {(item.color || item.size) && (
                        <div className="text-[11px] text-[#554E42] mt-0.5 space-x-2">
                          {item.color && <span>Color: {item.color}</span>}
                          {item.size && <span>Size: {item.size}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono-num text-[11px] text-[#3B352C] whitespace-nowrap">
                      {item.sku || '—'}
                    </td>
                    <td className="px-3 py-3 text-center font-mono-num">{item.quantity}</td>
                    <td className="px-3 py-3 text-right font-mono-num whitespace-nowrap">
                      {formatBDT(item.unitPriceBDT, 'en')}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num font-semibold whitespace-nowrap">
                      {formatBDT(item.unitPriceBDT * item.quantity, 'en')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Right-Aligned Totals */}
          <div className="flex justify-end">
            <div className="w-full sm:w-72 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#3B352C]">
                <span>Subtotal:</span>
                <span className="font-mono-num font-medium">
                  {formatBDT(order.subtotalBDT, 'en')}
                </span>
              </div>
              {Boolean(order.discountBDT && order.discountBDT > 0) && (
                <div className="flex items-center justify-between text-[#1F7A60]">
                  <span>Discount{order.promoCode ? ` (${order.promoCode})` : ''}:</span>
                  <span className="font-mono-num">
                    -{formatBDT(order.discountBDT || 0, 'en')}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[#3B352C]">
                <span>Delivery Charge:</span>
                <span className="font-mono-num">
                  {order.deliveryFeeBDT === 0
                    ? 'Complimentary'
                    : formatBDT(order.deliveryFeeBDT, 'en')}
                </span>
              </div>
              <div className="pt-2 mt-1 border-t border-[#9D7B3B]/80 flex items-center justify-between">
                <span className="font-sans-ui font-bold text-xs tracking-wider uppercase text-[#23201B]">
                  GRAND TOTAL:
                </span>
                <span className="font-display text-lg font-semibold text-[#9D7B3B] font-mono-num">
                  {formatBDT(order.totalBDT, 'en')}
                </span>
              </div>
            </div>
          </div>

          {order.notes && (
            <div className="text-[11px] text-[#554E42] border-t border-[#C7AB71]/40 pt-3">
              <strong className="uppercase tracking-wider font-sans-ui text-[10px] text-[#26221C]">
                Customer Note:
              </strong>{' '}
              {order.notes}
            </div>
          )}

          {/* Centered Ornate Flourish & Footer */}
          <footer className="pt-4 text-center space-y-1.5">
            <div className="flex items-center justify-center gap-3">
              <span className="h-px w-24 sm:w-32 bg-[#C7AB71]" />
              <svg
                viewBox="0 0 64 16"
                className="w-14 h-3.5 text-[#9D7B3B] shrink-0"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M2 8H18C22 8 24 3 28 3C30.5 3 32 5.5 32 8C32 5.5 33.5 3 36 3C40 3 42 8 46 8H62"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <circle cx="32" cy="11" r="2" fill="currentColor" />
                <circle cx="21" cy="11" r="1.2" fill="currentColor" />
                <circle cx="43" cy="11" r="1.2" fill="currentColor" />
              </svg>
              <span className="h-px w-24 sm:w-32 bg-[#C7AB71]" />
            </div>

            <p className="text-xs text-[#2B2720] pt-1">
              Thank you for choosing DP Fashion {tagline}.
            </p>
            <p className="text-[11px] text-[#4E463B] font-sans-ui">
              DP Fashion &nbsp;|&nbsp; <span className="font-mono-num">{contactPhone}</span> &nbsp;|&nbsp; {contactEmail}
            </p>
          </footer>
        </div>
      </div>
    </div>
  );
}
