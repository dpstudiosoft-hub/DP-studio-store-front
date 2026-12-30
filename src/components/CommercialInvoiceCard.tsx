import { useState } from 'react';
import { formatBDT, type Language, type Order } from '../lib/commerce';
import { formatDualCalendarTimestamp } from '../lib/banglaDate';
import dpCrestLogo from '../assets/images/dp_fashion_crest_logo.jpg';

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

function CrestEmblem({ brandName }: { brandName: string }) {
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div className="mx-auto w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-[#B2914F] bg-[#FAF6EC] shadow-sm flex items-center justify-center">
      {logoFailed ? (
        <span className="font-display text-xs font-bold tracking-wider text-[#6E5422] uppercase text-center px-2">
          {brandName}
        </span>
      ) : (
        <img
          src={dpCrestLogo}
          alt={`${brandName} Crest`}
          onError={() => setLogoFailed(true)}
          className="w-full h-full object-cover object-center"
        />
      )}
    </div>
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
  const dualCalendar = formatDualCalendarTimestamp(order.createdAt || new Date().toISOString());
  const contactPhone = brand?.contactPhone || '+880 1700-000000';
  const contactEmail = brand?.contactEmail || 'hello@dpfashion.example';

  const verificationLabel = String(order.paymentVerificationStatus || 'pending_cod')
    .replace(/_/g, ' ')
    .toUpperCase();
  const methodDisplay = METHOD_LABEL[order.paymentMethod] || String(order.paymentMethod).toUpperCase();
  const categoryDiscount = Math.max(0, Number(order.categoryDiscountBDT || 0));
  const promoDiscount = Math.max(0, Number(order.promoDiscountBDT || 0));
  const loyaltyDiscount = Math.max(0, Number(order.loyaltyDiscountBDT || 0));
  const totalDiscount = Math.max(0, Number(order.discountBDT || 0));
  const hasSplitDiscounts = categoryDiscount > 0 || promoDiscount > 0 || loyaltyDiscount > 0;
  const maxCapApplied = Boolean(order.discountCapApplied);

  return (
    <div
      className={`dp-invoice-print-target relative bg-[#FAF6EC] text-[#23201B] p-3 sm:p-5 rounded-sm shadow-lg max-w-[210mm] mx-auto font-serif ${className}`}
    >
      {/* Outer Antique Gold Border */}
      <div className="relative border border-[#B2914F] p-1 sm:p-1.5 bg-[#FAF6EC] overflow-hidden">
        <GoldCornerFiligree position="top-right" />
        <GoldCornerFiligree position="bottom-left" />

        {/* Inner Double Hairline Gold Frame */}
        <div className="relative border border-[#C7AB71]/80 px-4 py-6 sm:px-9 sm:py-8 space-y-6">
          {/* Top Centered Crest + Brand Wordmark */}
          <header className="text-center space-y-1.5 pt-1">
            <CrestEmblem brandName={brandName} />
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[0.12em] text-[#9D7B3B] uppercase">
              {brandName}
            </h2>
            <p className="font-sans-ui text-[11px] sm:text-xs tracking-[0.22em] text-[#2B2720] font-semibold uppercase">
              OFFICIAL COMMERCIAL INVOICE
            </p>
          </header>

          {/* Centered Metadata Bar */}
          <div className="space-y-1 py-2.5 text-[11px] sm:text-xs text-[#26221C] font-sans-ui text-center">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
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
                <strong className="font-semibold tracking-wider">TIME:</strong>{' '}
                <span className="font-mono-num">{dualCalendar.dhakaTimeEn}</span>
              </span>
            </div>
            <div className="text-[11px] text-[#4E463B]">
              <span className="font-mono-num">{dualCalendar.gregorianDateEn}</span>
              <span className="mx-2 text-[#B2914F]">|</span>
              <span>
                {lang === 'bn' ? dualCalendar.bangla.formattedBn : dualCalendar.bangla.formattedEn}
              </span>
            </div>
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
                  {order.address}, {order.city} (
                  {order.shippingZone === 'dhaka'
                    ? 'dhaka'
                    : order.shippingZone === 'sub_dhaka'
                      ? 'sub dhaka'
                      : 'outside dhaka'}
                  )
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
                  <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-semibold">ITEM &amp; VARIATION</th>
                  <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-semibold whitespace-nowrap">SKU</th>
                  <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-semibold whitespace-nowrap">QTY</th>
                  <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-semibold whitespace-nowrap">UNIT</th>
                  <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-semibold whitespace-nowrap">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C7AB71]/45">
                {order.items.map((item, idx) => (
                  <tr key={idx} className="divide-x divide-[#C7AB71]/55 align-middle">
                    <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-[#23201B]">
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
                    <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle font-mono-num text-[11px] text-[#3B352C] whitespace-nowrap">
                      {item.sku || '—'}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums whitespace-nowrap">{item.quantity}</td>
                    <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums whitespace-nowrap">
                      {formatBDT(item.unitPriceBDT, 'en')}
                    </td>
                    <td className="px-3 sm:px-4 py-2.5 sm:py-3 align-middle text-right font-mono-num tabular-nums font-semibold whitespace-nowrap">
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
              {hasSplitDiscounts ? (
                <>
                  {categoryDiscount > 0 && (
                    <div className="flex items-center justify-between text-[#1F7A60]">
                      <span>Category Discount:</span>
                      <span className="font-mono-num tabular-nums">
                        -{formatBDT(categoryDiscount, 'en')}
                      </span>
                    </div>
                  )}
                  {promoDiscount > 0 && (
                    <div className="flex items-center justify-between text-[#1F7A60]">
                      <span>Promo Discount{order.promoCode ? ` (${order.promoCode})` : ''}:</span>
                      <span className="font-mono-num tabular-nums">
                        -{formatBDT(promoDiscount, 'en')}
                      </span>
                    </div>
                  )}
                  {loyaltyDiscount > 0 && (
                    <div className="flex items-center justify-between text-[#1F7A60]">
                      <span>
                        Loyalty Reward
                        {order.loyaltyDiscountPercent ? ` (${order.loyaltyDiscountPercent}%)` : ''}:
                      </span>
                      <span className="font-mono-num tabular-nums">
                        -{formatBDT(loyaltyDiscount, 'en')}
                      </span>
                    </div>
                  )}
                  {totalDiscount > 0 && (
                    <div className="flex items-center justify-between text-[#1F7A60] font-semibold">
                      <span>
                        Total Discount{maxCapApplied ? ' (Max Cap Applied)' : ''}:
                      </span>
                      <span className="font-mono-num tabular-nums">
                        -{formatBDT(totalDiscount, 'en')}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                totalDiscount > 0 && (
                  <div className="flex items-center justify-between text-[#1F7A60]">
                    <span>
                      Discount{order.promoCode ? ` (${order.promoCode})` : ''}
                      {maxCapApplied ? ' (Max Cap Applied)' : ''}:
                    </span>
                    <span className="font-mono-num tabular-nums">
                      -{formatBDT(totalDiscount, 'en')}
                    </span>
                  </div>
                )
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
