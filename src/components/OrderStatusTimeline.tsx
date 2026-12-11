import { Check, Clock, PackageCheck, Truck, XCircle } from 'lucide-react';
import type { Language, OrderStatus } from '../lib/commerce';

const STEPS: Array<{
  key: Exclude<OrderStatus, 'cancelled'>;
  labelEn: string;
  labelBn: string;
  Icon: typeof Clock;
}> = [
  { key: 'pending', labelEn: 'Placed', labelBn: 'অর্ডার প্রাপ্ত', Icon: Clock },
  { key: 'confirmed', labelEn: 'Confirmed', labelBn: 'নিশ্চিত', Icon: PackageCheck },
  { key: 'shipped', labelEn: 'Shipped', labelBn: 'পথে আছে', Icon: Truck },
  { key: 'delivered', labelEn: 'Delivered', labelBn: 'ডেলিভার্ড', Icon: Check },
];

export function OrderStatusTimeline({
  status,
  lang,
  surface = 'ivory',
}: {
  status: OrderStatus;
  lang: Language;
  surface?: 'ivory' | 'dark';
}) {
  const isDark = surface === 'dark';

  if (status === 'cancelled') {
    return (
      <div
        className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs ${
          isDark
            ? 'bg-red-950/40 border-red-400/30 text-red-200'
            : 'bg-red-50 border-red-300/70 text-red-800'
        }`}
      >
        <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">
          {lang === 'bn' ? 'অর্ডারটি বাতিল করা হয়েছে' : 'Order Cancelled'}
        </span>
      </div>
    );
  }

  const activeIdx = Math.max(
    0,
    STEPS.findIndex((s) => s.key === status)
  );

  return (
    <div className="w-full pt-1">
      <div className="grid grid-cols-4 gap-2">
        {STEPS.map((step, idx) => {
          const completed = idx <= activeIdx;
          const current = idx === activeIdx;
          const Icon = step.Icon;

          return (
            <div key={step.key} className="flex flex-col items-center text-center gap-1.5 relative">
              <div className="w-full flex items-center">
                <div
                  className={`h-[2px] flex-1 ${
                    idx === 0
                      ? 'bg-transparent'
                      : idx <= activeIdx
                        ? 'bg-[#C6A15B]'
                        : isDark
                          ? 'bg-[#F7F7F4]/15'
                          : 'bg-[#25282C]/12'
                  }`}
                />
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors shrink-0 ${
                    current
                      ? 'bg-[#C6A15B] border-[#C6A15B] text-[#25282C]'
                      : completed
                        ? 'bg-[#C6A15B]/20 border-[#C6A15B] text-[#967433]'
                        : isDark
                          ? 'bg-[#25282C] border-[#F7F7F4]/20 text-[#F7F7F4]/60'
                          : 'bg-[#F7F7F4] border-[#25282C]/15 text-[#5A5D63]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <div
                  className={`h-[2px] flex-1 ${
                    idx === STEPS.length - 1
                      ? 'bg-transparent'
                      : idx < activeIdx
                        ? 'bg-[#C6A15B]'
                        : isDark
                          ? 'bg-[#F7F7F4]/15'
                          : 'bg-[#25282C]/12'
                  }`}
                />
              </div>
              <span
                className={`text-[11px] font-medium leading-tight ${
                  current
                    ? isDark
                      ? 'text-[#C6A15B]'
                      : 'text-[#967433]'
                    : completed
                      ? isDark
                        ? 'text-[#F7F7F4]'
                        : 'text-[#25282C]'
                      : isDark
                        ? 'text-[#F7F7F4]/60'
                        : 'text-[#5A5D63]'
                }`}
              >
                {lang === 'bn' ? step.labelBn : step.labelEn}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
