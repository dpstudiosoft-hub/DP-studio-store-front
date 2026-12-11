import { useState, type FormEvent } from 'react';
import { MessageCircle, Send, Sparkles, TicketCheck, X } from 'lucide-react';
import {
  isValidPublicHttpUrl,
  type CustomerPublic,
  type Language,
  type Product,
  type SiteCMSConfig,
} from '../lib/commerce';
import type { AppAuthUser } from '../lib/supabaseClient';
import { isLocalMockModeEnabled } from '../lib/supabaseService';
import { t } from '../lib/i18n';
// TODO: REMOVE BEFORE PRODUCTION
import { getMockSessionRole, getMockState, mockCreateSupportTicket, mockTrackOrder } from '../lib/mockStore';

interface AIConciergeWidgetProps {
  lang: Language;
  cms: SiteCMSConfig;
  customer: CustomerPublic | null;
  authUser: AppAuthUser | null;
  products: Product[];
  onOpenProduct: (product: Product) => void;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
  recommendedProductIds?: string[];
  ticketId?: string | null;
}

export function AIConciergeWidget({
  lang,
  cms,
  customer,
  authUser,
  products,
  onOpenProduct,
}: AIConciergeWidgetProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const trimmedOrder = orderNumber.trim();
      const useMockCtx = isLocalMockModeEnabled() && getMockSessionRole() !== 'none';
      const mockState = useMockCtx ? getMockState() : null;
      const mockOrderSummary = useMockCtx && trimmedOrder ? mockTrackOrder(trimmedOrder) : null;

      const res = await fetch('/api/agent-b', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: trimmed,
          lang,
          customerName: customer?.name || authUser?.displayName || undefined,
          customerContact:
            customerContact.trim() || customer?.phone || customer?.email || undefined,
          customerUid: authUser?.uid || null,
          orderNumber: trimmedOrder || undefined,
          ...(useMockCtx && mockState
            ? {
                mockContext: {
                  products,
                  categories: mockState.categories,
                  dhakaDeliveryFee: cms.dhakaDeliveryFee,
                  outsideDhakaDeliveryFee: cms.outsideDhakaDeliveryFee,
                  freeShippingThreshold: cms.freeShippingThreshold,
                  orderTracking: mockOrderSummary,
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Agent B could not respond.');
      }

      if (useMockCtx && data.needsSupportTicket && data.ticketId) {
        mockCreateSupportTicket({
          id: String(data.ticketId),
          source: 'agent_b',
          customerUid: authUser?.uid || null,
          customerName: customer?.name || authUser?.displayName || 'Store Visitor',
          customerContact: customerContact.trim() || customer?.phone || customer?.email || '',
          orderNumber: trimmedOrder || undefined,
          question: trimmed,
          agentReplySummary: data.reply || '',
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply || '',
          recommendedProductIds: Array.isArray(data.recommendedProductIds)
            ? data.recommendedProductIds
            : [],
          ticketId: data.ticketId || null,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'error',
          text: err instanceof Error ? err.message : 'Unable to reach DP Studio concierge.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const hasWhatsapp = Boolean(cms.socialLinks.whatsappNumber.replace(/[^0-9]/g, ''));
  const hasMessenger = Boolean(cms.socialLinks.messengerUsername.trim());
  const safeFacebookUrl = isValidPublicHttpUrl(cms.socialLinks.facebookUrl)
    ? cms.socialLinks.facebookUrl.trim()
    : '';

  return (
    <div className="no-print fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
      {open && (
        <div
          className="dp-modal-enter w-[calc(100vw-2rem)] sm:w-96 atelier-glass-modal-dark rounded-xl border border-[#F7F7F4]/15 overflow-hidden shadow-2xl"
          role="dialog"
          aria-label={t(lang, 'aiConciergeTitle')}
        >
          <div className="px-4 py-3.5 bg-[#1F2226] border-b border-[#F7F7F4]/12 flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-[#F7F7F4] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C6A15B]" aria-hidden="true" />
                <span>{t(lang, 'aiConciergeTitle')}</span>
              </div>
              <div className="text-[11px] text-[#F7F7F4]/65">{t(lang, 'aiConciergeSubtitle')}</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close AI assistant"
              className="w-8 h-8 rounded-md text-[#F7F7F4]/70 hover:text-[#F7F7F4] hover:bg-[#25282C] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="h-64 overflow-y-auto p-4 space-y-3 text-sm bg-[#25282C]">
            {messages.length === 0 && (
              <div className="p-3.5 rounded-lg bg-[#1F2226] border border-[#F7F7F4]/12 text-xs text-[#F7F7F4]/75 leading-relaxed">
                {lang === 'bn'
                  ? 'আসসালামু আলাইকুম! DP Studio-এর জর্জেট, লন ও কটন আনস্টিচড থ্রি-পিস, লাইভ স্টক, ডেলিভারি চার্জ বা অর্ডার স্ট্যাটাস সম্পর্কে প্রশ্ন করুন। পাইকারি অর্ডারের জন্য /wholesale দেখুন।'
                  : 'Welcome to DP Studio. Ask about Pakistani-inspired unstitched three-piece collections in Georgette, Lawn & Cotton, live stock, delivery rates, or order tracking. Visit /wholesale for bulk inquiries.'}
              </div>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className="space-y-2">
                <div
                  className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'ml-8 bg-[#C6A15B]/18 border border-[#C6A15B]/35 text-[#F7F7F4]'
                      : m.role === 'error'
                        ? 'bg-red-950/50 border border-red-400/30 text-red-200'
                        : 'mr-6 bg-[#1F2226] border border-[#F7F7F4]/12 text-[#F7F7F4]'
                  }`}
                >
                  {m.text}
                </div>
                {m.recommendedProductIds && m.recommendedProductIds.length > 0 && (
                  <div className="mr-6 flex flex-wrap gap-1.5">
                    {m.recommendedProductIds
                      .map((id) => products.find((p) => p.id === id))
                      .filter((p): p is Product => Boolean(p))
                      .slice(0, 3)
                      .map((prod) => (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => onOpenProduct(prod)}
                          className="px-2.5 py-1 rounded bg-[#1F2226] border border-[#C6A15B]/45 text-[11px] text-[#C6A15B] hover:bg-[#C6A15B]/15 transition-colors text-left"
                        >
                          {lang === 'bn' ? prod.titleBn : prod.titleEn}
                        </button>
                      ))}
                  </div>
                )}
                {m.ticketId && (
                  <div className="mr-6 px-3 py-2 rounded-lg bg-[#C6A15B]/14 border border-[#C6A15B]/35 text-[11px] text-[#F7F7F4] flex items-center gap-2">
                    <TicketCheck className="w-3.5 h-3.5 text-[#C6A15B] shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? `সাপোর্ট টিকিট খোলা হয়েছে: ${m.ticketId}`
                        : `Support ticket opened: ${m.ticketId}`}
                    </span>
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="mr-8 p-3 rounded-lg bg-[#1F2226] border border-[#F7F7F4]/12 text-xs text-[#F7F7F4]/70">
                {lang === 'bn' ? 'লাইভ ক্যাটালগ যাচাই করা হচ্ছে...' : 'Checking live catalog...'}
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 bg-[#1F2226] border-t border-[#F7F7F4]/12 space-y-2 text-[11px] text-[#F7F7F4]/70">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                placeholder={lang === 'bn' ? 'অর্ডার # (ঐচ্ছিক)' : 'Order # (optional)'}
                aria-label="Order Number for AI Lookup"
                className="px-2.5 py-1.5 rounded bg-[#25282C] border border-[#F7F7F4]/18 font-mono-num text-[#F7F7F4] text-[11px] focus:outline-none focus:border-[#C6A15B]"
              />
              <input
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
                placeholder={lang === 'bn' ? 'ফোন/ইমেইল (ঐচ্ছিক)' : 'Phone/Email (optional)'}
                aria-label="Contact info for support ticket"
                className="px-2.5 py-1.5 rounded bg-[#25282C] border border-[#F7F7F4]/18 text-[#F7F7F4] text-[11px] focus:outline-none focus:border-[#C6A15B]"
              />
            </div>

            {(hasWhatsapp || hasMessenger || safeFacebookUrl) && (
              <div className="flex items-center justify-between pt-1.5 border-t border-[#F7F7F4]/10">
                <span>{lang === 'bn' ? 'সরাসরি চ্যাট:' : 'Direct channels:'}</span>
                <div className="flex items-center gap-3">
                  {hasWhatsapp && (
                    <a
                      href={`https://wa.me/${cms.socialLinks.whatsappNumber.replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#C6A15B] hover:underline"
                    >
                      {t(lang, 'chatWhatsApp')}
                    </a>
                  )}
                  {hasMessenger && (
                    <a
                      href={`https://m.me/${encodeURIComponent(cms.socialLinks.messengerUsername.trim())}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#C6A15B] hover:underline"
                    >
                      {t(lang, 'chatMessenger')}
                    </a>
                  )}
                  {safeFacebookUrl && (
                    <a
                      href={safeFacebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#C6A15B] hover:underline"
                    >
                      Facebook
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleAsk}
            className="p-3 bg-[#1F2226] border-t border-[#F7F7F4]/12 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t(lang, 'aiAskPlaceholder')}
              aria-label={t(lang, 'aiAskPlaceholder')}
              className="flex-1 px-3 py-2 rounded-lg bg-[#25282C] border border-[#F7F7F4]/18 text-xs text-[#F7F7F4] focus:outline-none focus:border-[#C6A15B]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label={t(lang, 'send')}
              className="atelier-btn-primary px-3.5 py-2 text-xs flex items-center gap-1 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t(lang, 'aiConciergeTitle')}
        className="px-4 py-2.5 rounded-full bg-[#25282C] hover:bg-[#1F2226] text-[#F7F7F4] border border-[#C6A15B]/60 font-semibold text-xs shadow-xl flex items-center gap-2 transition-colors whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4 text-[#C6A15B]" />
        <span>{t(lang, 'aiConciergeTitle')}</span>
      </button>
    </div>
  );
}
