import type { ReactNode } from 'react';

export interface MudoEmblemProps {
  size?: number;
  className?: string;
  title?: string;
}

export function MudoEmblem({
  size = 36,
  className = '',
  title = '무한도전 아카이브 엠블럼',
}: MudoEmblemProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      className={className}
    >
      <rect width="128" height="128" rx="28" fill="#1B2E59" />
      <rect
        x="7"
        y="7"
        width="114"
        height="114"
        rx="22"
        fill="#142244"
        stroke="#F4B400"
        strokeWidth="2.5"
      />
      <circle cx="28" cy="26" r="3" fill="#F4B400" />
      <rect x="35" y="24.5" width="26" height="3" rx="1.5" fill="#F6F5F0" fillOpacity="0.72" />
      <rect
        x="82"
        y="23.5"
        width="22"
        height="5"
        rx="2.5"
        fill="#F4B400"
        fillOpacity="0.25"
        stroke="#F4B400"
        strokeWidth="1"
      />
      <path
        d="M42.5 76C32.283 76 24 67.717 24 57.5C24 47.283 32.283 39 42.5 39C51.5 39 57.8 46 64 57.5C70.2 69 76.5 76 85.5 76C95.717 76 104 67.717 104 57.5C104 47.283 95.717 39 85.5 39C76.5 39 70.2 46 64 57.5C57.8 69 51.5 76 42.5 76Z"
        stroke="#F6F5F0"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42.5 76C32.283 76 24 67.717 24 57.5C24 47.283 32.283 39 42.5 39C51.5 39 57.8 46 64 57.5"
        stroke="#F4B400"
        strokeWidth="8.5"
        strokeLinecap="round"
      />
      <circle cx="64" cy="57.5" r="12" fill="#1B2E59" stroke="#F4B400" strokeWidth="2.2" />
      <path d="M60.5 52L70.5 57.5L60.5 63V52Z" fill="#F4B400" />
      <rect x="24" y="92" width="80" height="14" rx="7" fill="#F6F5F0" />
      <rect x="31" y="97" width="14" height="4" rx="2" fill="#1B2E59" />
      <rect x="49" y="97" width="30" height="4" rx="2" fill="#F4B400" />
      <rect x="83" y="97" width="14" height="4" rx="2" fill="#1B2E59" />
    </svg>
  );
}

const FORMAT_META: Record<string, { labelKo: string; code: string }> = {
  chase: { labelKo: '추격전', code: 'CHS' },
  music_festival: { labelKo: '가요제', code: 'MUS' },
  sitcom_skit: { labelKo: '상황극', code: 'SKT' },
  talk_studio: { labelKo: '스튜디오', code: 'STD' },
  long_project: { labelKo: '장기기획', code: 'PRJ' },
  travel_variety: { labelKo: '여행·특집', code: 'TRV' },
  physical_challenge: { labelKo: '도전·대결', code: 'CHL' },
  calendar_annual: { labelKo: '달력·연말', code: 'CAL' },
  documentary_empathy: { labelKo: '역사·감동', code: 'DOC' },
};

const ERA_META: Record<string, { shortCode: string; years: string; accent: string }> = {
  'era-1-reckless': { shortCode: '1기', years: '05', accent: '#F4B400' },
  'era-2-unreasonable': { shortCode: '2기', years: '05~06', accent: '#F4B400' },
  'era-3-early-classic': { shortCode: '3기', years: '06~08', accent: '#F4B400' },
  'era-4-golden-6': { shortCode: '4기', years: '08~12', accent: '#F4B400' },
  'era-5-10th-anniv': { shortCode: '5기', years: '12~15', accent: '#F4B400' },
  'era-6-late-finale': { shortCode: '6기', years: '15~18', accent: '#F4B400' },
};

function renderFormatArtwork(formatId?: string): ReactNode {
  switch (formatId) {
    case 'chase':
      return (
        <g opacity="0.32">
          <circle cx="256" cy="90" r="54" stroke="#F6F5F0" strokeWidth="1.5" />
          <circle cx="256" cy="90" r="34" stroke="#F4B400" strokeWidth="1.5" strokeDasharray="6 4" />
          <circle cx="256" cy="90" r="14" stroke="#F4B400" strokeWidth="2.5" />
          <path d="M180 128L216 106L236 118L256 90" stroke="#F4B400" strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case 'music_festival':
      return (
        <g opacity="0.34">
          <circle cx="254" cy="92" r="46" stroke="#F6F5F0" strokeWidth="2" />
          <circle cx="254" cy="92" r="30" stroke="#F4B400" strokeWidth="2" strokeDasharray="8 5" />
          <circle cx="254" cy="92" r="12" fill="#F4B400" />
          <rect x="176" y="106" width="8" height="36" rx="4" fill="#F4B400" />
          <rect x="190" y="90" width="8" height="52" rx="4" fill="#F6F5F0" />
        </g>
      );
    case 'sitcom_skit':
      return (
        <g opacity="0.34">
          <rect x="206" y="42" width="90" height="84" rx="8" stroke="#F6F5F0" strokeWidth="2" />
          <rect x="206" y="42" width="90" height="20" rx="5" fill="#F4B400" />
          <path d="M220 42L229 62M242 42L251 62M264 42L273 62" stroke="#142244" strokeWidth="3" />
        </g>
      );
    case 'talk_studio':
      return (
        <g opacity="0.34">
          <rect x="236" y="42" width="28" height="46" rx="14" stroke="#F4B400" strokeWidth="2.5" />
          <path d="M224 72C224 87 236 98 250 98C264 98 276 87 276 72" stroke="#F6F5F0" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="250" y1="98" x2="250" y2="122" stroke="#F6F5F0" strokeWidth="2.5" />
          <rect x="230" y="122" width="40" height="6" rx="3" fill="#F4B400" />
        </g>
      );
    case 'long_project':
      return (
        <g opacity="0.34">
          <path d="M170 132C205 132 222 104 252 84C276 68 292 52 308 52" stroke="#F4B400" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="204" cy="118" r="5" fill="#F6F5F0" />
          <circle cx="252" cy="84" r="6" fill="#F4B400" />
          <circle cx="298" cy="52" r="8" fill="#F4B400" stroke="#F6F5F0" strokeWidth="2" />
        </g>
      );
    case 'travel_variety':
      return (
        <g opacity="0.34">
          <circle cx="254" cy="90" r="44" stroke="#F6F5F0" strokeWidth="2" />
          <circle cx="254" cy="90" r="32" stroke="#F4B400" strokeWidth="1.5" strokeDasharray="4 4" />
          <path d="M254 52L264 90L254 128L244 90L254 52Z" fill="#F6F5F0" />
          <path d="M254 52L264 90H244L254 52Z" fill="#F4B400" />
        </g>
      );
    case 'physical_challenge':
      return (
        <g opacity="0.34">
          <circle cx="254" cy="94" r="44" stroke="#F6F5F0" strokeWidth="2.5" />
          <circle cx="254" cy="94" r="32" stroke="#F4B400" strokeWidth="3" strokeDasharray="14 6" />
          <path d="M254 94V68M254 94L274 104" stroke="#F4B400" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      );
    case 'calendar_annual':
      return (
        <g opacity="0.34">
          <rect x="206" y="42" width="90" height="90" rx="8" stroke="#F6F5F0" strokeWidth="2" />
          <rect x="206" y="42" width="90" height="20" rx="8" fill="#F4B400" />
          <rect x="220" y="74" width="14" height="12" rx="2" fill="#F6F5F0" />
          <rect x="242" y="74" width="14" height="12" rx="2" fill="#F4B400" />
          <rect x="264" y="74" width="14" height="12" rx="2" fill="#F6F5F0" />
          <rect x="220" y="96" width="14" height="12" rx="2" fill="#F4B400" />
          <rect x="242" y="96" width="14" height="12" rx="2" fill="#F6F5F0" />
        </g>
      );
    case 'documentary_empathy':
      return (
        <g opacity="0.34">
          <rect x="210" y="48" width="84" height="80" rx="10" stroke="#F4B400" strokeWidth="2.5" />
          <path d="M210 88H294M252 48V128" stroke="#F4B400" strokeWidth="2" />
          <circle cx="252" cy="88" r="14" fill="#F4B400" />
        </g>
      );
    default:
      return (
        <g opacity="0.28">
          <path
            d="M212 108C197 108 186 97 186 84C186 71 197 60 212 60C224 60 232 69 240 84C248 99 256 108 268 108C283 108 294 97 294 84C294 71 283 60 268 60C256 60 248 69 240 84C232 99 224 108 212 108Z"
            stroke="#F4B400"
            strokeWidth="8"
            strokeLinecap="round"
          />
        </g>
      );
  }
}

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
  const meta = (formatId && FORMAT_META[formatId]) || { labelKo: '무도 아카이브', code: 'ARC' };
  const text = label ?? meta.labelKo;
  const iconPx = size === 'sm' ? 14 : 18;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md bg-[#1B2E59] text-[#F6F5F0] border border-[#F4B400]/40 ${
        size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
      } font-bold tracking-tight ${className}`}
    >
      <svg
        width={iconPx}
        height={iconPx}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="12" cy="12" r="9" stroke="#F4B400" strokeWidth="2.2" />
        <path
          d="M8.5 14C7.1 14 6 13 6 11.7C6 10.4 7.1 9.4 8.5 9.4C9.8 9.4 10.8 10.4 12 11.7C13.2 13 14.2 14 15.5 14C16.9 14 18 13 18 11.7C18 10.4 16.9 9.4 15.5 9.4C14.2 9.4 13.2 10.4 12 11.7C10.8 13 9.8 14 8.5 14Z"
          stroke="#F6F5F0"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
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
  const meta = (eraId && ERA_META[eraId]) || { shortCode: 'ARC', years: '05~18', accent: '#F4B400' };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded bg-[#142244] text-[#F6F5F0] border border-[#F4B400]/50 font-bold tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
      } ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400] shrink-0" aria-hidden="true" />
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

  return (
    <div
      role="img"
      aria-label={alt ?? title}
      className={`w-full h-full bg-[#1B2E59] text-[#F6F5F0] relative flex flex-col justify-between select-none overflow-hidden ${
        compact ? 'p-1.5' : 'p-3'
      } ${className}`}
    >
      {/* Bespoke Editorial Broadcast Plate SVG */}
      <svg
        aria-hidden="true"
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <rect width="320" height="180" fill="#1B2E59" />
        <rect
          x="8"
          y="8"
          width="304"
          height="164"
          rx="8"
          fill="#142244"
          stroke="#F4B400"
          strokeOpacity="0.4"
          strokeWidth="1.5"
        />
        <line x1="16" y1="38" x2="304" y2="38" stroke="#F6F5F0" strokeOpacity="0.12" strokeWidth="1" />
        {renderFormatArtwork(formatId)}
      </svg>

      {compact ? (
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-center text-center gap-1 px-1">
          <span className="inline-block px-1.5 py-0.5 rounded bg-[#F4B400] text-[#141519] text-[9px] font-extrabold leading-none tracking-tight">
            {badge ?? formatMeta?.labelKo ?? '무도'}
          </span>
          <span className="text-[10px] font-bold text-[#F6F5F0] leading-tight line-clamp-2 break-keep">
            {title}
          </span>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F4B400] text-[#141519] text-[10px] font-extrabold tracking-tight">
              {badge ?? '무한도전 아카이브'}
            </span>
            <div className="flex items-center gap-1">
              {formatMeta && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#1B2E59]/90 border border-[#F6F5F0]/20 text-[#F6F5F0]">
                  {formatMeta.labelKo}
                </span>
              )}
              {eraMeta ? (
                <EraCrestBadge eraId={eraId} compact />
              ) : (
                <span className="text-[10px] font-semibold tracking-wider text-[#F6F5F0]/75">
                  ARCHIVAL RECORD
                </span>
              )}
            </div>
          </div>

          <div className="relative z-10 min-w-0">
            <p className="text-[13px] font-extrabold text-[#F6F5F0] leading-snug line-clamp-2 break-keep">
              {title}
            </p>
            {subtitle && (
              <p className="text-[10px] text-[#F6F5F0]/80 mt-0.5 truncate tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
