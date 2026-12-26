import { useEffect, useState } from 'react';
import type { Episode, Special, YouTubePart } from '../types/archive';
import { getSortedOriginalParts } from '../lib/youtubeLinker';

export interface ThumbnailPair {
  thumbnailUrl: string;
  hqThumbnailUrl: string | null;
}

export function deriveMqThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
}

export function deriveHqThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function deriveHqFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/\/(mqdefault|sddefault|default)\.jpg(\?.*)?$/i.test(url)) {
    return url.replace(/\/(mqdefault|sddefault|default)\.jpg(\?.*)?$/i, '/hqdefault.jpg$2');
  }
  return null;
}

export function getPartThumbnailUrls(part: YouTubePart): {
  thumbnailUrl: string | null;
  hqThumbnailUrl: string | null;
} {
  const primary = part.thumbnail_url ?? (part.video_id ? deriveMqThumbnailUrl(part.video_id) : null);
  const hq =
    part.hq_thumbnail_url ??
    (part.video_id ? deriveHqThumbnailUrl(part.video_id) : deriveHqFromThumbnailUrl(primary));
  return { thumbnailUrl: primary, hqThumbnailUrl: hq };
}

export function getEpisodeThumbnailUrls(episode: Episode): {
  thumbnailUrl: string | null;
  hqThumbnailUrl: string | null;
} {
  const sortedParts = getSortedOriginalParts(episode);
  const firstPart = sortedParts[0] ?? episode.youtube.parts[0];
  const primary =
    episode.thumbnail_url ??
    firstPart?.thumbnail_url ??
    (firstPart?.video_id ? deriveMqThumbnailUrl(firstPart.video_id) : null);
  const hq =
    episode.hq_thumbnail_url ??
    firstPart?.hq_thumbnail_url ??
    (firstPart?.video_id ? deriveHqThumbnailUrl(firstPart.video_id) : deriveHqFromThumbnailUrl(primary));
  return { thumbnailUrl: primary, hqThumbnailUrl: hq };
}

export function getSpecialPreviewThumbnails(
  special: Special,
  episodes: Episode[] = []
): ThumbnailPair[] {
  if (special.preview_thumbnails && special.preview_thumbnails.length > 0) {
    const pairs: ThumbnailPair[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < special.preview_thumbnails.length && pairs.length < 4; i += 1) {
      const url = special.preview_thumbnails[i];
      if (!url || seen.has(url)) continue;
      seen.add(url);
      pairs.push({
        thumbnailUrl: url,
        hqThumbnailUrl: special.preview_hq_thumbnails?.[i] ?? deriveHqFromThumbnailUrl(url),
      });
    }
    if (pairs.length > 0) return pairs;
  }

  if (special.thumbnail_url) {
    return [
      {
        thumbnailUrl: special.thumbnail_url,
        hqThumbnailUrl: deriveHqFromThumbnailUrl(special.thumbnail_url),
      },
    ];
  }

  const pairs: ThumbnailPair[] = [];
  const seenUrls = new Set<string>();

  // Pass 1: 1 representative thumbnail per distinct episode
  for (const ep of episodes) {
    if (pairs.length >= 4) break;
    const { thumbnailUrl, hqThumbnailUrl } = getEpisodeThumbnailUrls(ep);
    if (thumbnailUrl && !seenUrls.has(thumbnailUrl)) {
      seenUrls.add(thumbnailUrl);
      pairs.push({ thumbnailUrl, hqThumbnailUrl });
    }
  }

  // Pass 2: fill remaining slots from distinct parts if fewer than 4 episodes
  if (pairs.length < 4) {
    for (const ep of episodes) {
      const parts = getSortedOriginalParts(ep);
      for (const part of parts) {
        if (pairs.length >= 4) break;
        const { thumbnailUrl, hqThumbnailUrl } = getPartThumbnailUrls(part);
        if (thumbnailUrl && !seenUrls.has(thumbnailUrl)) {
          seenUrls.add(thumbnailUrl);
          pairs.push({ thumbnailUrl, hqThumbnailUrl });
        }
      }
      if (pairs.length >= 4) break;
    }
  }

  return pairs;
}

type ImageStage = 'mq' | 'hq' | 'placeholder';

export interface ThumbnailImageProps {
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  alt: string;
  badge?: string;
  placeholderTitle?: string;
  placeholderSubtitle?: string;
  className?: string;
  fillContainer?: boolean;
  compact?: boolean;
  testId?: string;
}

export function ThumbnailImage({
  thumbnailUrl,
  hqThumbnailUrl,
  alt,
  badge,
  placeholderTitle,
  placeholderSubtitle,
  className = '',
  fillContainer = false,
  compact = false,
  testId,
}: ThumbnailImageProps) {
  const [stage, setStage] = useState<ImageStage>(() => (thumbnailUrl ? 'mq' : 'placeholder'));

  useEffect(() => {
    setStage(thumbnailUrl ? 'mq' : 'placeholder');
  }, [thumbnailUrl, hqThumbnailUrl]);

  const effectiveHq = hqThumbnailUrl || deriveHqFromThumbnailUrl(thumbnailUrl);
  const activeSrc =
    stage === 'mq' ? thumbnailUrl : stage === 'hq' ? effectiveHq : null;

  const handleError = () => {
    if (stage === 'mq' && effectiveHq && effectiveHq !== thumbnailUrl) {
      setStage('hq');
    } else {
      setStage('placeholder');
    }
  };

  const containerSizeClass = fillContainer ? 'w-full h-full' : 'aspect-video w-full';

  return (
    <div
      data-testid={testId}
      className={`${containerSizeClass} relative overflow-hidden bg-[#1B2E59] ${className}`}
    >
      {activeSrc && stage !== 'placeholder' ? (
        <img
          src={activeSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={handleError}
          className="w-full h-full object-cover block"
        />
      ) : (
        <div
          role="img"
          aria-label={alt}
          className="w-full h-full bg-[#1B2E59] text-[#F6F5F0] relative flex flex-col justify-between p-2.5 select-none"
        >
          {/* Subtle archival frame motif */}
          <svg
            aria-hidden="true"
            viewBox="0 0 160 90"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
          >
            <rect
              x="6"
              y="6"
              width="148"
              height="78"
              rx="4"
              fill="none"
              stroke="#F6F5F0"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <line x1="6" y1="22" x2="154" y2="22" stroke="#F4B400" strokeWidth="1" />
          </svg>

          {compact ? (
            <div className="relative z-10 w-full h-full flex flex-col items-center justify-center text-center gap-1 px-1">
              <span className="inline-block px-1.5 py-0.5 rounded bg-[#F4B400] text-[#141519] text-[9px] font-extrabold leading-none tracking-tight">
                {badge ?? '무도'}
              </span>
              {placeholderTitle && (
                <span className="text-[10px] font-bold text-[#F6F5F0] leading-tight line-clamp-2 break-keep">
                  {placeholderTitle}
                </span>
              )}
            </div>
          ) : (
            <>
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F4B400] text-[#141519] text-[10px] font-extrabold tracking-tight">
                  {badge ?? '무한도전 아카이브'}
                </span>
                <span className="text-[10px] font-semibold text-[#F6F5F0]/75">
                  ARCHIVAL RECORD
                </span>
              </div>

              <div className="relative z-10 min-w-0">
                <p className="text-[13px] font-extrabold text-[#F6F5F0] leading-snug line-clamp-2 break-keep">
                  {placeholderTitle ?? alt}
                </p>
                {placeholderSubtitle && (
                  <p className="text-[10px] text-[#F6F5F0]/75 mt-0.5 truncate tabular-nums">
                    {placeholderSubtitle}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export interface SpecialThumbnailCollageProps {
  special: Special;
  episodes?: Episode[];
  className?: string;
  testId?: string;
}

export function SpecialThumbnailCollage({
  special,
  episodes = [],
  className = '',
  testId,
}: SpecialThumbnailCollageProps) {
  const tiles = getSpecialPreviewThumbnails(special, episodes);

  if (tiles.length === 0) {
    return (
      <ThumbnailImage
        thumbnailUrl={null}
        hqThumbnailUrl={null}
        alt={`${special.title_ko} 아카이브 카드`}
        badge={`특집 · ${special.episode_count}화`}
        placeholderTitle={special.title_ko}
        placeholderSubtitle={
          special.end_date !== special.start_date
            ? `${special.start_date} ~ ${special.end_date}`
            : special.start_date
        }
        className={`rounded-lg border border-[#E4E1D8] ${className}`}
        testId={testId}
      />
    );
  }

  if (tiles.length === 1) {
    return (
      <ThumbnailImage
        thumbnailUrl={tiles[0].thumbnailUrl}
        hqThumbnailUrl={tiles[0].hqThumbnailUrl}
        alt={`${special.title_ko} 대표 썸네일`}
        badge={`특집 · ${special.episode_count}화`}
        placeholderTitle={special.title_ko}
        className={`rounded-lg border border-[#E4E1D8] ${className}`}
        testId={testId}
      />
    );
  }

  if (tiles.length === 2) {
    return (
      <div
        data-testid={testId}
        className={`aspect-video w-full grid grid-cols-2 gap-0.5 rounded-lg overflow-hidden border border-[#E4E1D8] bg-[#E4E1D8] ${className}`}
      >
        {tiles.map((tile, idx) => (
          <div key={`${tile.thumbnailUrl}-${idx}`} className="w-full h-full min-h-0">
            <ThumbnailImage
              thumbnailUrl={tile.thumbnailUrl}
              hqThumbnailUrl={tile.hqThumbnailUrl}
              alt={`${special.title_ko} 썸네일 ${idx + 1}`}
              badge={`${idx + 1}화`}
              placeholderTitle={special.title_ko}
              fillContainer
              compact
            />
          </div>
        ))}
      </div>
    );
  }

  if (tiles.length === 3) {
    return (
      <div
        data-testid={testId}
        className={`aspect-video w-full grid grid-cols-2 grid-rows-2 gap-0.5 rounded-lg overflow-hidden border border-[#E4E1D8] bg-[#E4E1D8] ${className}`}
      >
        <div className="row-span-2 w-full h-full min-h-0">
          <ThumbnailImage
            thumbnailUrl={tiles[0].thumbnailUrl}
            hqThumbnailUrl={tiles[0].hqThumbnailUrl}
            alt={`${special.title_ko} 썸네일 1`}
            badge={`특집 · ${special.episode_count}화`}
            placeholderTitle={special.title_ko}
            fillContainer
            compact
          />
        </div>
        {tiles.slice(1, 3).map((tile, idx) => (
          <div key={`${tile.thumbnailUrl}-${idx + 1}`} className="w-full h-full min-h-0">
            <ThumbnailImage
              thumbnailUrl={tile.thumbnailUrl}
              hqThumbnailUrl={tile.hqThumbnailUrl}
              alt={`${special.title_ko} 썸네일 ${idx + 2}`}
              badge={`${idx + 2}`}
              placeholderTitle={special.title_ko}
              fillContainer
              compact
            />
          </div>
        ))}
      </div>
    );
  }

  // 4+ thumbnails -> 2x2 grid (max 4)
  return (
    <div
      data-testid={testId}
      className={`aspect-video w-full grid grid-cols-2 grid-rows-2 gap-0.5 rounded-lg overflow-hidden border border-[#E4E1D8] bg-[#E4E1D8] ${className}`}
    >
      {tiles.slice(0, 4).map((tile, idx) => (
        <div key={`${tile.thumbnailUrl}-${idx}`} className="w-full h-full min-h-0">
          <ThumbnailImage
            thumbnailUrl={tile.thumbnailUrl}
            hqThumbnailUrl={tile.hqThumbnailUrl}
            alt={`${special.title_ko} 썸네일 ${idx + 1}`}
            badge={`${idx + 1}`}
            placeholderTitle={special.title_ko}
            fillContainer
            compact
          />
        </div>
      ))}
    </div>
  );
}
