import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { LogoSlot } from './LogoSlot';

/**
 * Compatibility adapter mapping legacy BrandLogoMark props onto the single-file DP Fashion LogoSlot.
 */
export function BrandLogoMark({
  logoImageUrl,
  brandName,
  size = 'md',
  surface = 'paper',
}: {
  logoImageUrl?: string;
  brandName: string;
  logoText?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'crest';
  surface?: 'paper' | 'ink';
}) {
  return (
    <LogoSlot
      logoImageUrl={logoImageUrl}
      brandName={brandName || 'DP FASHION'}
      surface={surface}
      size={size}
      showSubline={size === 'lg' || size === 'xl'}
    />
  );
}

/**
 * Pure CSS reveal wrapper (zero heavy JS animation library dependency).
 */
export function SectionReveal({
  children,
  className = '',
}: {
  children: ReactNode;
  variant?: 'rise' | 'editorial' | 'scale';
  delay?: number;
  className?: string;
}) {
  return <div className={className}>{children}</div>;
}

function ParallaxAtelierFrameInner({
  containerRef,
  offsetPx,
  children,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  offsetPx: number;
  children: ReactNode;
}) {
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-offsetPx, offsetPx]);
  return <motion.div style={{ y }}>{children}</motion.div>;
}

/**
 * Hydration-safe scroll parallax wrapper. Always mounts containerRef first so
 * motion/react useScroll never throws "Target ref is defined but not hydrated".
 */
export function ParallaxAtelierFrame({
  children,
  offsetPx = 24,
  className = '',
}: {
  children: ReactNode;
  offsetPx?: number;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  return (
    <div ref={containerRef} className={`relative overflow-hidden ${className}`}>
      {hydrated && containerRef.current ? (
        <ParallaxAtelierFrameInner containerRef={containerRef} offsetPx={offsetPx}>
          {children}
        </ParallaxAtelierFrameInner>
      ) : (
        children
      )}
    </div>
  );
}
