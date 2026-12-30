import type { TypographyRoleEntry } from '../lib/typography';
import { sanitizeFontFamilyName } from '../lib/typography';

export interface VariableFontLogoProps {
  brandName: string;
  subline?: string;
  surface?: 'paper' | 'ink';
  titleClass?: string;
  showSubline?: boolean;
  logoTypography?: TypographyRoleEntry;
}

export function VariableFontLogo({
  brandName,
  subline = 'New Digital Point',
  surface = 'paper',
  titleClass = 'text-base',
  showSubline = true,
  logoTypography,
}: VariableFontLogoProps) {
  const isInk = surface === 'ink';
  const customFamily = logoTypography?.familyName
    ? `'${sanitizeFontFamilyName(logoTypography.familyName)}', var(--dp-font-display, Georgia, serif)`
    : undefined;

  return (
    <span className="flex flex-col leading-none text-left min-w-0">
      <span
        style={customFamily ? { fontFamily: customFamily } : undefined}
        className={`dp-logo-wordmark font-display font-semibold tracking-[0.06em] whitespace-nowrap ${titleClass} ${
          isInk ? 'text-dp-on-dark' : 'text-dp-ink'
        }`}
      >
        {brandName}
      </span>
      {showSubline && subline && (
        <span
          className={`font-sans-ui text-[10px] tracking-[0.18em] uppercase mt-0.5 whitespace-nowrap ${
            isInk ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
          }`}
        >
          {subline}
        </span>
      )}
    </span>
  );
}
