import type { Language, PaymentMethod, PaymentMethodSetting } from '../lib/commerce';

/**
 * Custom-crafted COD (Cash on Delivery) SVG emblem:
 * Luxury hand-off banknote + parcel seal + Taka emblem.
 */
export function CodPaymentIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 40"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Back banknote shadow layer */}
      <rect x="7" y="9" width="44" height="25" rx="4" fill="#175C48" opacity="0.22" />
      {/* Crisp main banknote */}
      <rect
        x="4"
        y="6"
        width="44"
        height="25"
        rx="4"
        fill="#E8F6F1"
        stroke="#1F7A60"
        strokeWidth="2.2"
      />
      {/* Inner currency frame */}
      <rect
        x="8"
        y="10"
        width="36"
        height="17"
        rx="2"
        stroke="#1F7A60"
        strokeWidth="1.2"
        strokeDasharray="2.5 2"
      />
      {/* Corner rosettes */}
      <circle cx="12" cy="14" r="1.5" fill="#1F7A60" />
      <circle cx="40" cy="23" r="1.5" fill="#1F7A60" />
      {/* Central banknote crest */}
      <circle cx="26" cy="18.5" r="6.5" fill="#1F7A60" />
      <text
        x="26"
        y="22.3"
        textAnchor="middle"
        fill="#FAFDFC"
        fontSize="10.5"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
      >
        ৳
      </text>
      {/* Gold delivery coin seal overlapping top-right */}
      <circle cx="49" cy="13" r="9.5" fill="#D49E3C" stroke="#FAFDFC" strokeWidth="2" />
      <path
        d="M45 13.2L47.8 16L53.5 10.3"
        stroke="#152A31"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Custom-crafted BANK / Card SVG emblem:
 * Architectural bank pediment, fluted columns + smart chip accent.
 */
export function BankPaymentIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 40"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Architectural classical bank building */}
      <path
        d="M11 14L31 5L51 14H11Z"
        fill="#1E3740"
        stroke="#152A31"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="31" cy="10.5" r="2" fill="#D49E3C" />
      <rect x="13" y="14.5" width="36" height="3" rx="1" fill="#2A4D58" />
      {/* Columns */}
      <rect x="16" y="18" width="4" height="11" rx="0.8" fill="#1E3740" />
      <rect x="24.5" y="18" width="4" height="11" rx="0.8" fill="#1E3740" />
      <rect x="33.5" y="18" width="4" height="11" rx="0.8" fill="#1E3740" />
      <rect x="42" y="18" width="4" height="11" rx="0.8" fill="#1E3740" />
      {/* Stepped Plinth */}
      <rect x="11" y="29" width="40" height="3" rx="1" fill="#152A31" />
      <rect x="8.5" y="32" width="45" height="3" rx="1" fill="#D49E3C" />
      {/* Micro card badge bottom-right */}
      <rect
        x="41"
        y="21"
        width="18"
        height="12"
        rx="2.5"
        fill="#1F7A60"
        stroke="#FAFDFC"
        strokeWidth="1.6"
      />
      <rect x="44" y="24.5" width="4.5" height="3.2" rx="0.7" fill="#F5D384" />
      <rect x="44" y="29.3" width="11" height="1.4" rx="0.7" fill="#FAFDFC" opacity="0.85" />
    </svg>
  );
}

export interface PaymentMethodTile {
  key: PaymentMethod;
  labelEn: string;
  labelBn: string;
  enabled: boolean;
  reasonDisabled?: string;
}

interface PaymentMethodGridProps {
  lang: Language;
  selected: PaymentMethod;
  methods: Record<PaymentMethod, PaymentMethodSetting>;
  cardGatewayReady: boolean;
  onSelect: (method: PaymentMethod) => void;
}

export function PaymentMethodGrid({
  lang,
  selected,
  methods,
  cardGatewayReady,
  onSelect,
}: PaymentMethodGridProps) {
  const tiles: PaymentMethodTile[] = [
    {
      key: 'cod',
      labelEn: 'COD',
      labelBn: 'ক্যাশ',
      enabled: methods?.cod?.enabled !== false,
    },
    {
      key: 'bkash',
      labelEn: 'bKash',
      labelBn: 'বিকাশ',
      enabled: Boolean(methods?.bkash?.enabled),
    },
    {
      key: 'nagad',
      labelEn: 'Nagad',
      labelBn: 'নগদ',
      enabled: Boolean(methods?.nagad?.enabled),
    },
    {
      key: 'rocket',
      labelEn: 'Rocket',
      labelBn: 'রকেট',
      enabled: Boolean(methods?.rocket?.enabled),
    },
    {
      key: 'card',
      labelEn: 'Bank',
      labelBn: 'ব্যাংক',
      enabled: Boolean(methods?.card?.enabled && cardGatewayReady),
      reasonDisabled:
        methods?.card?.enabled && !cardGatewayReady
          ? lang === 'bn'
            ? 'গেটওয়ে প্রস্তুত নয়'
            : 'Gateway Pending'
          : undefined,
    },
  ];

  function renderIcon(key: PaymentMethod) {
    if (key === 'cod') {
      return <CodPaymentIcon className="w-10 h-6 sm:w-11 sm:h-7" />;
    }
    if (key === 'card') {
      return <BankPaymentIcon className="w-10 h-6 sm:w-11 sm:h-7" />;
    }
    if (key === 'bkash') {
      return (
        <img
          src="/assets/payments/bkash.svg"
          alt="bKash"
          className="h-5 sm:h-6 w-auto max-w-full object-contain"
        />
      );
    }
    if (key === 'nagad') {
      return (
        <img
          src="/assets/payments/nagad.svg"
          alt="Nagad"
          className="h-5 sm:h-6 w-auto max-w-full object-contain"
        />
      );
    }
    return (
      <img
        src="/assets/payments/rocket.svg"
        alt="Rocket"
        className="h-5 sm:h-6 w-auto max-w-full object-contain"
      />
    );
  }

  return (
    <div
      className="grid grid-cols-5 gap-1.5 sm:gap-2.5 pt-1"
      role="radiogroup"
      aria-label={lang === 'bn' ? 'পেমেন্ট মাধ্যম নির্বাচন' : 'Select payment method'}
    >
      {tiles.map((tile) => {
        const isSelected = tile.enabled && selected === tile.key;
        const label = lang === 'bn' ? tile.labelBn : tile.labelEn;

        return (
          <button
            key={tile.key}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-disabled={!tile.enabled}
            disabled={!tile.enabled}
            data-selected={isSelected ? 'true' : 'false'}
            title={
              tile.enabled
                ? label
                : tile.reasonDisabled ||
                  (lang === 'bn' ? `${label} বর্তমানে বন্ধ আছে` : `${label} currently unavailable`)
            }
            onClick={() => {
              if (tile.enabled) onSelect(tile.key);
            }}
            className={`relative flex flex-col items-center justify-between rounded-xl px-1.5 py-2 sm:px-2 sm:py-2.5 border text-center select-none ${
              tile.enabled
                ? isSelected
                  ? 'dp-pay-card-25d border-dp-accent-dark bg-dp-accent/25 text-dp-on-dark cursor-pointer'
                  : 'dp-pay-card-25d border-dp-on-dark/20 bg-dp-ink-panel text-dp-on-dark/90 hover:border-dp-accent-dark/80 cursor-pointer'
                : 'dp-pay-card-disabled border-dp-on-dark/10 bg-dp-ink-input text-dp-on-dark/45'
            }`}
          >
            {/* White/ivory logo tray keeps official vector marks razor crisp */}
            <span
              className={`w-full h-8 sm:h-9 rounded-lg flex items-center justify-center px-1.5 transition-colors ${
                tile.enabled
                  ? isSelected
                    ? 'bg-[#FAFDFC] shadow-sm ring-1 ring-dp-accent/40'
                    : 'bg-[#F5F8F7] shadow-inner'
                  : 'bg-[#D6DCE0]'
              }`}
            >
              {renderIcon(tile.key)}
            </span>

            <span className="mt-1.5 w-full flex flex-col items-center leading-tight">
              <span className="text-[10px] sm:text-[11px] font-semibold tracking-tight truncate w-full">
                {label}
              </span>
              <span
                className={`text-[8px] sm:text-[9px] uppercase tracking-wider font-mono-num mt-0.5 ${
                  !tile.enabled
                    ? 'text-dp-on-dark/40'
                    : isSelected
                      ? 'text-dp-accent-dark font-semibold'
                      : 'text-dp-on-dark/55'
                }`}
              >
                {!tile.enabled
                  ? lang === 'bn'
                    ? 'বন্ধ'
                    : 'Off'
                  : isSelected
                    ? lang === 'bn'
                      ? 'নির্বাচিত'
                      : 'Active'
                    : lang === 'bn'
                      ? 'চালু'
                      : 'Ready'}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
