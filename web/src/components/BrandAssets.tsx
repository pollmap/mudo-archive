export function resolveBrandAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export interface MudoEmblemProps {
  size?: number;
  className?: string;
  title?: string;
  withBacking?: boolean;
  variant?: 'editorial' | 'sticker';
}

export function MudoEmblem({
  size = 44,
  className = '',
  title = '무한도전 공식 로고',
  withBacking = false,
  variant = 'editorial',
}: MudoEmblemProps) {
  const src = resolveBrandAssetUrl('brand/mudo-logo.png');
  const applySticker = !withBacking && variant === 'sticker';
  const imgEl = (
    <img
      src={src}
      alt={title}
      width={Math.round(size * 1.5)}
      height={size}
      decoding="async"
      className={`object-contain select-none shrink-0 ${applySticker ? 'mudo-logo-sticker' : ''} ${className}`}
      style={
        applySticker
          ? {
              filter:
                'drop-shadow(0 0 1.5px rgba(250,248,242,0.96)) drop-shadow(0 0 5px rgba(250,248,242,0.45))',
            }
          : undefined
      }
    />
  );

  if (!withBacking) {
    return imgEl;
  }

  return (
    <span className="inline-flex items-center justify-center rounded-xl bg-[#FAF8F2]/95 px-2 py-1 shadow-[0_0_16px_rgba(255,255,255,0.2)] shrink-0">
      {imgEl}
    </span>
  );
}

export const FORMAT_META: Record<
  string,
  { labelKo: string; shortKo: string; code: string; color: string; softBg: string }
> = {
  chase: {
    labelKo: '추격전·심리전',
    shortKo: '추격전',
    code: 'CHS',
    color: '#F87171',
    softBg: 'rgba(229, 9, 20, 0.18)',
  },
  music_festival: {
    labelKo: '가요제·음악',
    shortKo: '가요제',
    code: 'MUS',
    color: '#F5C518',
    softBg: 'rgba(245, 197, 24, 0.16)',
  },
  sitcom_skit: {
    labelKo: '무한상사·콩트',
    shortKo: '상황극',
    code: 'SKT',
    color: '#FB923C',
    softBg: 'rgba(251, 146, 60, 0.16)',
  },
  long_project: {
    labelKo: '장기 프로젝트',
    shortKo: '장기기획',
    code: 'PRJ',
    color: '#46D369',
    softBg: 'rgba(70, 211, 105, 0.16)',
  },
  travel_variety: {
    labelKo: '해외·여행',
    shortKo: '여행',
    code: 'TRV',
    color: '#2DD4BF',
    softBg: 'rgba(45, 212, 191, 0.16)',
  },
  talk_studio: {
    labelKo: '토크·스튜디오',
    shortKo: '토크',
    code: 'STD',
    color: '#60A5FA',
    softBg: 'rgba(96, 165, 250, 0.16)',
  },
  physical_challenge: {
    labelKo: '도전·극한알바',
    shortKo: '도전',
    code: 'CHL',
    color: '#A78BFA',
    softBg: 'rgba(167, 139, 250, 0.16)',
  },
  calendar_annual: {
    labelKo: '달력·연말',
    shortKo: '달력',
    code: 'CAL',
    color: '#F472B6',
    softBg: 'rgba(244, 114, 182, 0.16)',
  },
  documentary_empathy: {
    labelKo: '배달·역사·감동',
    shortKo: '역사·감동',
    code: 'DOC',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
  },
};

export const ERA_META: Record<
  string,
  { shortCode: string; labelKo: string; years: string; color: string }
> = {
  'era-1-reckless': { shortCode: '1기', labelKo: '무모한 도전', years: '05', color: '#A3A3A3' },
  'era-2-unreasonable': { shortCode: '2기', labelKo: '무리한·퀴즈', years: '05~06', color: '#A78BFA' },
  'era-3-early-classic': { shortCode: '3기', labelKo: '초기 도약', years: '06~08', color: '#2DD4BF' },
  'era-4-golden-6': { shortCode: '4기', labelKo: '황금기', years: '08~12', color: '#F5C518' },
  'era-5-10th-anniv': { shortCode: '5기', labelKo: '10주년·대형', years: '12~15', color: '#F87171' },
  'era-6-late-finale': { shortCode: '6기', labelKo: '후기·종영', years: '16~18', color: '#60A5FA' },
};

export interface FormatIconBadgeProps {
  formatId?: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function FormatIconBadge({
  formatId,
  label,
  size = 'sm',
  className = '',
}: FormatIconBadgeProps) {
  const meta = (formatId && FORMAT_META[formatId]) || {
    labelKo: '무도 아카이브',
    shortKo: '아카이브',
    code: 'ARC',
    color: '#B3B3B3',
    softBg: 'rgba(255, 255, 255, 0.08)',
  };
  const text = label ?? meta.shortKo;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-bold tracking-tight border border-white/10 ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'
      } ${className}`}
      style={{
        backgroundColor: meta.softBg,
        color: meta.color,
      }}
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      />
      <span>{text}</span>
    </span>
  );
}

export interface EraCrestBadgeProps {
  eraId?: string;
  label?: string;
  compact?: boolean;
  className?: string;
}

export function EraCrestBadge({
  eraId,
  label,
  compact = false,
  className = '',
}: EraCrestBadgeProps) {
  const meta = (eraId && ERA_META[eraId]) || {
    shortCode: 'ARC',
    labelKo: '아카이브',
    years: '05~18',
    color: '#B3B3B3',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded bg-[#232323] border border-white/12 text-white font-bold tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
      } ${className}`}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      />
      <span>{label ?? `${meta.shortCode} · ${meta.years}`}</span>
    </span>
  );
}

export interface MudoArchivalCoverProps {
  title: string;
  subtitle?: string;
  badge?: string;
  formatId?: string;
  eraId?: string;
  compact?: boolean;
  alt?: string;
  className?: string;
}

export function MudoArchivalCover({
  title,
  subtitle,
  badge,
  formatId,
  eraId,
  compact = false,
  alt,
  className = '',
}: MudoArchivalCoverProps) {
  const formatMeta = formatId ? FORMAT_META[formatId] : undefined;
  const eraMeta = eraId ? ERA_META[eraId] : undefined;
  const logoSrc = resolveBrandAssetUrl('brand/mudo-logo.png');

  return (
    <div
      role="img"
      aria-label={alt ?? title}
      className={`w-full h-full bg-[#181818] text-white relative flex flex-col justify-between select-none overflow-hidden ${
        compact ? 'p-1.5' : 'p-3.5'
      } ${className}`}
    >
      {/* Subtle OTT cinema vignette & official Mudo watermark */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 82% 24%, rgba(229,9,20,0.20) 0%, rgba(245,197,24,0.08) 38%, rgba(24,24,24,0.95) 75%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-0 right-0 h-1"
        style={{ backgroundColor: formatMeta?.color ?? '#E50914' }}
      />
      {!compact && (
        <div
          aria-hidden="true"
          className="absolute right-2.5 bottom-2.5 w-24 h-16 opacity-35 pointer-events-none select-none bg-contain bg-no-repeat bg-right-bottom"
          style={{
            backgroundImage: `url("${logoSrc}")`,
            filter: 'drop-shadow(0 0 2px rgba(250,248,242,0.85))',
          }}
        />
      )}

      {compact ? (
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-center text-center gap-1 px-1">
          <span className="inline-block px-1.5 py-0.5 rounded bg-[#E50914] text-white text-[9px] font-extrabold leading-none tracking-tight">
            {badge ?? formatMeta?.shortKo ?? '무도'}
          </span>
          <span className="text-[10px] font-bold text-white leading-tight line-clamp-2 break-keep">
            {title}
          </span>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F5C518] text-[#141414] text-[10px] font-black tracking-tight">
              {badge ?? 'MUDOFLIX ARCHIVE'}
            </span>
            <div className="flex items-center gap-1">
              {formatMeta && (
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-white/10"
                  style={{ backgroundColor: formatMeta.softBg, color: formatMeta.color }}
                >
                  {formatMeta.shortKo}
                </span>
              )}
              {eraMeta && <EraCrestBadge eraId={eraId} compact />}
            </div>
          </div>

          <div className="relative z-10 min-w-0 pr-16">
            <p className="text-[14px] font-extrabold text-white leading-snug line-clamp-2 break-keep">
              {title}
            </p>
            {subtitle && (
              <p className="text-[11px] text-[#B3B3B3] mt-0.5 truncate tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
