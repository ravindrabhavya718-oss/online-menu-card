interface BrandLogoProps {
  brandName?: string;
  tagline?: string;
  theme?: 'dark' | 'light';
  compact?: boolean;
  logoUrl?: string;
}

export function BrandLogo({
  brandName = 'RK RESTAURANT – Since 1971',
  tagline,
  theme = 'dark',
  compact = false,
  logoUrl,
}: BrandLogoProps) {
  const textColor = theme === 'dark' ? 'text-[#FAF7F2]' : 'text-[#141416]';
  const subColor = theme === 'dark' ? 'text-[#C9A45C]' : 'text-[#9E7B38]';

  return (
    <div className="inline-flex items-center gap-3">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={`${brandName} logo`}
          width={compact ? 36 : 44}
          height={compact ? 36 : 44}
          className="h-10 w-10 rounded-xl border border-[#C9A45C]/40 object-cover"
        />
      ) : (
        <svg
          width={compact ? 36 : 44}
          height={compact ? 36 : 44}
          viewBox="0 0 64 64"
          role="img"
          aria-label={`${brandName} emblem`}
          className="shrink-0"
        >
          <rect width="64" height="64" rx="16" fill="#141416" />
          <rect
            x="3.5"
            y="3.5"
            width="57"
            height="57"
            rx="13"
            fill="none"
            stroke="#C9A45C"
            strokeWidth="1.75"
            strokeOpacity="0.65"
          />
          <path
            d="M32 13L46 47H40.8L37.6 38.8H26.4L23.2 47H18L32 13ZM28.1 34.4H35.9L32 24.1L28.1 34.4Z"
            fill="#C9A45C"
          />
          <circle cx="32" cy="51.5" r="2" fill="#E6C98B" />
        </svg>
      )}
      <div className="min-w-0">
        <span className={`font-display block truncate text-xl font-semibold tracking-[0.14em] uppercase ${textColor}`}>
          {brandName}
        </span>
        {!compact && tagline ? (
          <span className={`block truncate text-[11px] font-medium tracking-[0.18em] uppercase ${subColor}`}>
            {tagline}
          </span>
        ) : null}
      </div>
    </div>
  );
}
