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
}

export function MudoEmblem({
  size = 44,
  className = '',
  title = '무한도전 공식 로고',
}: MudoEmblemProps) {
  const src = resolveBrandAssetUrl('brand/mudo-logo.png');
  return (
    <img
      src={src}
      alt={title}
      width={Math.round(size * 1.5)}
      height={size}
      decoding="async"
      className={`object-contain select-none shrink-0 ${className}`}
    />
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
    color: '#B91C1C',
    softBg: '#FEF2F2',
  },
  music_festival: {
    labelKo: '가요제·음악',
    shortKo: '가요제',
    code: 'MUS',
    color: '#A16207',
    softBg: '#FEFCE8',
  },
  sitcom_skit: {
    labelKo: '무한상사·콩트',
    shortKo: '상황극',
    code: 'SKT',
    color: '#0F766E',
    softBg: '#F0FDFA',
  },
  long_project: {
    labelKo: '장기 프로젝트',
    shortKo: '장기기획',
    code: 'PRJ',
    color: '#1D4ED8',
    softBg: '#EFF6FF',
  },
  travel_variety: {
    labelKo: '해외·여행',
    shortKo: '여행',
    code: 'TRV',
    color: '#0369A1',
    softBg: '#F0F9FF',
  },
  talk_studio: {
    labelKo: '토크·스튜디오',
    shortKo: '토크',
    code: 'STD',
    color: '#4A3F42',
    softBg: '#F4F1EC',
  },
  physical_challenge: {
    labelKo: '도전·극한알바',
    shortKo: '도전',
    code: 'CHL',
    color: '#15803D',
    softBg: '#F0FDF4',
  },
  calendar_annual: {
    labelKo: '달력·연말',
    shortKo: '달력',
    code: 'CAL',
    color: '#6D28D9',
    softBg: '#F5F3FF',
  },
  documentary_empathy: {
    labelKo: '배달·역사·감동',
    shortKo: '역사·감동',
    code: 'DOC',
    color: '#9A3412',
    softBg: '#FFF7ED',
  },
};

export const ERA_META: Record<
  string,
  { shortCode: string; labelKo: string; years: string; color: string }
> = {
  'era-1-reckless': { shortCode: '1기', labelKo: '무모한 도전', years: '05', color: '#6E6359' },
  'era-2-unreasonable': { shortCode: '2기', labelKo: '무리한·퀴즈', years: '05~06', color: '#5D6A54' },
  'era-3-early-classic': { shortCode: '3기', labelKo: '초기 도약', years: '06~08', color: '#2F6F5E' },
  'era-4-golden-6': { shortCode: '4기', labelKo: '황금기', years: '08~12', color: '#C68A00' },
  'era-5-10th-anniv': { shortCode: '5기', labelKo: '10주년·대형', years: '12~15', color: '#9E3B33' },
  'era-6-late-finale': { shortCode: '6기', labelKo: '후기·종영', years: '16~18', color: '#4A3F42' },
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
    color: '#4A3F42',
    softBg: '#F4F1EC',
  };
  const text = label ?? meta.shortKo;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-bold tracking-tight ${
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
    color: '#4A3F42',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded bg-[#231F20] text-[#FAF8F2] font-bold tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
      } ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#FFCB05] shrink-0" aria-hidden="true" />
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
      className={`w-full h-full bg-[#262123] text-[#FAF8F2] relative flex flex-col justify-between select-none overflow-hidden ${
        compact ? 'p-1.5' : 'p-3.5'
      } ${className}`}
    >
      {/* Subtle archival stripe & official Mudo watermark */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 82% 28%, rgba(255,203,5,0.14) 0%, rgba(38,33,35,0) 60%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-0 right-0 h-1"
        style={{ backgroundColor: formatMeta?.color ?? '#FFCB05' }}
      />
      {!compact && (
        <div
          aria-hidden="true"
          className="absolute right-2 bottom-2 w-24 h-16 opacity-25 pointer-events-none select-none bg-contain bg-no-repeat bg-right-bottom"
          style={{ backgroundImage: `url("${logoSrc}")` }}
        />
      )}

      {compact ? (
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-center text-center gap-1 px-1">
          <span className="inline-block px-1.5 py-0.5 rounded bg-[#FFCB05] text-[#231F20] text-[9px] font-extrabold leading-none tracking-tight">
            {badge ?? formatMeta?.shortKo ?? '무도'}
          </span>
          <span className="text-[10px] font-bold text-[#FAF8F2] leading-tight line-clamp-2 break-keep">
            {title}
          </span>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#FFCB05] text-[#231F20] text-[10px] font-extrabold tracking-tight">
              {badge ?? '무한도전 아카이브'}
            </span>
            <div className="flex items-center gap-1">
              {formatMeta && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/10 text-[#FAF8F2]">
                  {formatMeta.shortKo}
                </span>
              )}
              {eraMeta && <EraCrestBadge eraId={eraId} compact />}
            </div>
          </div>

          <div className="relative z-10 min-w-0 pr-16">
            <p className="text-[14px] font-extrabold text-[#FAF8F2] leading-snug line-clamp-2 break-keep">
              {title}
            </p>
            {subtitle && (
              <p className="text-[11px] text-[#FAF8F2]/70 mt-0.5 truncate tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
