import { useEffect, useMemo, useState } from 'react';
import { Gift, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { Language } from '../lib/commerce';

const MEMORY_BEST_KEY = 'dpfashion_style_match_best_v1';
const SPIN_STATE_KEY = 'dpfashion_daily_spin_v1';

interface CardTile {
  uid: string;
  pairId: string;
  labelEn: string;
  labelBn: string;
  color: string;
}

const MEMORY_PAIRS: Array<{ pairId: string; labelEn: string; labelBn: string; color: string }> = [
  { pairId: 'lawn', labelEn: 'Swiss Lawn', labelBn: 'সুইস লন', color: '#4E8F7A' },
  { pairId: 'georgette', labelEn: 'Georgette', labelBn: 'জর্জেট', color: '#8A5B72' },
  { pairId: 'cotton', labelEn: 'Combed Cotton', labelBn: 'কম্বড কটন', color: '#3F6A8A' },
  { pairId: 'dupatta', labelEn: 'Organza', labelBn: 'অর্গানজা', color: '#B89242' },
];

const SPIN_REWARDS: Array<{ labelEn: string; labelBn: string; noteEn: string; noteBn: string }> = [
  {
    labelEn: 'Free Gift Wrap',
    labelBn: 'ফ্রি গিফট র‍্যাপ',
    noteEn: 'Mention this note in checkout remarks for complimentary wrapping.',
    noteBn: 'চেকআউট নোটে এটি উল্লেখ করলে ফ্রি গিফট র‍্যাপ পাবেন।',
  },
  {
    labelEn: '৳100 Treat Prompt',
    labelBn: '৳১০০ উপহার টিপস',
    noteEn: 'Check the Offers page for active instant discount campaigns.',
    noteBn: 'তাৎক্ষণিক ডিসকাউন্টের জন্য অফার পেজটি দেখে নিন।',
  },
  {
    labelEn: 'Early Drop Access',
    labelBn: 'নতুন ড্রপ অগ্রাধিকার',
    noteEn: 'New Swiss lawn shades drop every week — save your favorites.',
    noteBn: 'প্রতি সপ্তাহে নতুন সুইস লন আসে — পছন্দের তালিকা আপডেট রাখুন।',
  },
  {
    labelEn: 'Style Pick: Emerald',
    labelBn: 'স্টাইল পিক: পান্না সবুজ',
    noteEn: 'Deep emerald embroidered sets pair effortlessly with pearl jewelry.',
    noteBn: 'পান্না সবুজ এমব্রয়ডারির সাথে মুক্তার গয়না দারুণ মানাবে।',
  },
  {
    labelEn: 'Loyalty Reminder',
    labelBn: 'লয়্যালটি রিমাইন্ডার',
    noteEn: 'Every completed delivered order advances your DP Fashion reward track.',
    noteBn: 'প্রতিটি ডেলিভারড ও পেইড অর্ডার আপনার লয়্যালটি প্রগ্রেস বাড়ায়।',
  },
  {
    labelEn: 'Extra Care Guide',
    labelBn: 'ফ্যাব্রিক কেয়ার টিপস',
    noteEn: 'Cold gentle hand-wash preserves embroidery thread luster longer.',
    noteBn: 'ঠান্ডা পানিতে আলতো ধোয়া এমব্রয়ডারির উজ্জ্বলতা দীর্ঘদিন ধরে রাখে।',
  },
];

function buildShuffledDeck(): CardTile[] {
  const deck: CardTile[] = [];
  for (const pair of MEMORY_PAIRS) {
    deck.push({ uid: `${pair.pairId}-a`, ...pair });
    deck.push({ uid: `${pair.pairId}-b`, ...pair });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CustomerMiniGames({ lang }: { lang: Language }) {
  // Game 1: Style Match Memory
  const [deck, setDeck] = useState<CardTile[]>(() => buildShuffledDeck());
  const [flipped, setFlipped] = useState<string[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [moves, setMoves] = useState(0);
  const [bestScore, setBestScore] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(MEMORY_BEST_KEY));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });

  const isGameWon = matched.length === MEMORY_PAIRS.length;

  useEffect(() => {
    if (flipped.length !== 2) return;
    const [firstId, secondId] = flipped;
    const first = deck.find((c) => c.uid === firstId);
    const second = deck.find((c) => c.uid === secondId);
    if (!first || !second) return;

    if (first.pairId === second.pairId) {
      setMatched((prev) => (prev.includes(first.pairId) ? prev : [...prev, first.pairId]));
      setFlipped([]);
      return;
    }
    const timer = window.setTimeout(() => setFlipped([]), 650);
    return () => window.clearTimeout(timer);
  }, [flipped, deck]);

  useEffect(() => {
    if (!isGameWon || moves <= 0) return;
    if (bestScore === null || moves < bestScore) {
      setBestScore(moves);
      try {
        localStorage.setItem(MEMORY_BEST_KEY, String(moves));
      } catch {
        // ignore storage errors
      }
    }
  }, [isGameWon, moves, bestScore]);

  const handleFlip = (uid: string, pairId: string) => {
    if (flipped.length === 2 || flipped.includes(uid) || matched.includes(pairId)) return;
    const nextFlipped = [...flipped, uid];
    setFlipped(nextFlipped);
    if (nextFlipped.length === 2) {
      setMoves((m) => m + 1);
    }
  };

  const resetMemoryGame = () => {
    setDeck(buildShuffledDeck());
    setFlipped([]);
    setMatched([]);
    setMoves(0);
  };

  // Game 2: Daily Style Spin Wheel (1 spin/day client reward prompt)
  const todayKey = useMemo(() => getTodayKey(), []);
  const [spinState, setSpinState] = useState<{ date: string; rewardIdx: number } | null>(() => {
    try {
      const raw = localStorage.getItem(SPIN_STATE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { date?: string; rewardIdx?: number };
      if (parsed.date === todayKey && typeof parsed.rewardIdx === 'number') {
        return { date: todayKey, rewardIdx: parsed.rewardIdx % SPIN_REWARDS.length };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [spinning, setSpinning] = useState(false);
  const [wheelAngle, setWheelAngle] = useState(() => (spinState ? spinState.rewardIdx * 60 + 25 : 0));

  const handleSpin = () => {
    if (spinning || spinState?.date === todayKey) return;
    const pickedIdx = Math.floor(Math.random() * SPIN_REWARDS.length);
    setSpinning(true);
    setWheelAngle((prev) => prev + 360 * 4 + pickedIdx * 60 + 18);
    window.setTimeout(() => {
      const next = { date: todayKey, rewardIdx: pickedIdx };
      setSpinState(next);
      setSpinning(false);
      try {
        localStorage.setItem(SPIN_STATE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }, 1100);
  };

  const todayReward = spinState?.date === todayKey ? SPIN_REWARDS[spinState.rewardIdx] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Game 1: Style Match Memory */}
      <article className="atelier-panel p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-dp-accent-deep font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'মিনি গেম' : 'Style Break'}</span>
            </div>
            <h3 className="font-display text-lg font-semibold text-dp-ink mt-0.5">
              {lang === 'bn' ? 'ফ্যাব্রিক ম্যাচ মেমোরি' : 'Style Match Memory'}
            </h3>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono-num text-dp-ink-soft">
            <span>
              {lang === 'bn' ? 'চাল:' : 'Moves:'} <strong className="text-dp-ink">{moves}</strong>
            </span>
            {bestScore !== null && (
              <span className="inline-flex items-center gap-1 text-dp-accent-deep font-semibold">
                <Trophy className="w-3.5 h-3.5" />
                {bestScore}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2.5">
          {deck.map((tile) => {
            const revealed = flipped.includes(tile.uid) || matched.includes(tile.pairId);
            const isMatched = matched.includes(tile.pairId);
            return (
              <button
                key={tile.uid}
                type="button"
                onClick={() => handleFlip(tile.uid, tile.pairId)}
                aria-label={revealed ? (lang === 'bn' ? tile.labelBn : tile.labelEn) : 'Hidden card'}
                className={`aspect-square rounded-xl border text-[11px] font-medium p-1.5 flex flex-col items-center justify-center gap-1 transition-all ${
                  isMatched
                    ? 'border-dp-accent bg-dp-accent/12 text-dp-ink'
                    : revealed
                      ? 'border-dp-ink/30 bg-dp-paper-elevated text-dp-ink'
                      : 'border-dp-ink/15 bg-dp-paper-muted text-dp-ink-soft hover:border-dp-accent'
                }`}
              >
                {revealed ? (
                  <>
                    <span
                      className="w-4 h-4 rounded-full border border-white/70 shadow-sm"
                      style={{ backgroundColor: tile.color }}
                    />
                    <span className="leading-tight text-center text-[10px]">
                      {lang === 'bn' ? tile.labelBn : tile.labelEn}
                    </span>
                  </>
                ) : (
                  <span className="font-display text-sm text-dp-accent-deep">DP</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-dp-ink/10">
          <p className="text-xs text-dp-ink-soft">
            {isGameWon
              ? lang === 'bn'
                ? `অভিনন্দন! ${moves} চালে মিলিয়ে ফেলেছেন।`
                : `Matched all 4 pairs in ${moves} moves!`
              : lang === 'bn'
                ? 'একই ফ্যাব্রিকের ৪ জোড়া কার্ড মিলান।'
                : 'Match all 4 fabric pairs in the fewest moves.'}
          </p>
          <button
            type="button"
            onClick={resetMemoryGame}
            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'আবার খেলুন' : 'Reset'}</span>
          </button>
        </div>
      </article>

      {/* Game 2: Daily Style Spin Wheel */}
      <article className="atelier-panel p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-dp-accent-deep font-semibold">
              <Gift className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'দৈনিক রিওয়ার্ড প্রম্পট' : 'Once Per Day'}</span>
            </div>
            <h3 className="font-display text-lg font-semibold text-dp-ink mt-0.5">
              {lang === 'bn' ? 'ডেইলি স্টাইল স্পিন' : 'Daily Style Spin'}
            </h3>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-5 py-1">
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <span
              aria-hidden="true"
              className="absolute -top-1.5 left-1/2 -translate-x-1/2 z-10 w-0 h-0 border-l-[6px] border-r-[6px] border-t-[10px] border-l-transparent border-r-transparent border-t-dp-ink"
            />
            <div
              className="w-28 h-28 rounded-full border-4 border-dp-accent shadow-md transition-transform duration-1000 ease-out flex items-center justify-center"
              style={{
                transform: `rotate(${wheelAngle}deg)`,
                background:
                  'conic-gradient(#4E8F7A 0deg 60deg, #E8E1D3 60deg 120deg, #B89242 120deg 180deg, #3F6A8A 180deg 240deg, #D9CEBA 240deg 300deg, #8A5B72 300deg 360deg)',
              }}
            >
              <div className="w-9 h-9 rounded-full bg-dp-paper-elevated border border-dp-ink/20 flex items-center justify-center font-display text-xs font-bold text-dp-ink">
                DP
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-2 text-center sm:text-left">
            {todayReward ? (
              <>
                <div className="text-sm font-semibold text-dp-ink">
                  {lang === 'bn' ? todayReward.labelBn : todayReward.labelEn}
                </div>
                <p className="text-xs text-dp-ink-soft leading-relaxed">
                  {lang === 'bn' ? todayReward.noteBn : todayReward.noteEn}
                </p>
              </>
            ) : (
              <p className="text-xs text-dp-ink-soft leading-relaxed">
                {lang === 'bn'
                  ? 'প্রতিদিন একবার স্পিন করে আজকের স্টাইল নোট ও গিফট টিপস দেখে নিন।'
                  : 'Spin once daily to reveal a style tip or gift-wrap prompt (local browser perk).'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-dp-ink/10">
          <span className="text-[11px] text-dp-ink-soft">
            {todayReward
              ? lang === 'bn'
                ? 'আজকের স্পিন সম্পন্ন হয়েছে'
                : 'Completed for today'
              : lang === 'bn'
                ? '১ বার ফ্রি স্পিন বাকি'
                : '1 spin ready today'}
          </span>
          <button
            type="button"
            disabled={spinning || Boolean(todayReward)}
            onClick={handleSpin}
            className="atelier-btn-primary px-4 py-2 text-xs whitespace-nowrap disabled:opacity-45"
          >
            {spinning
              ? lang === 'bn'
                ? 'ঘুরছে...'
                : 'Spinning...'
              : todayReward
                ? lang === 'bn'
                  ? 'আগামীকাল আবার আসুন'
                  : 'Come back tomorrow'
                : lang === 'bn'
                  ? 'স্পিন করুন'
                  : 'Spin Now'}
          </button>
        </div>
      </article>
    </div>
  );
}
