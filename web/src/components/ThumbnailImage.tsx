import { useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import type { Episode, Special, YouTubePart } from '../types/archive';
import { getSortedOriginalParts } from '../lib/youtubeLinker';
import { MudoArchivalCover } from './BrandAssets';

export interface ThumbnailPair {
  thumbnailUrl: string;
  hqThumbnailUrl: string | null;
}

export function deriveMaxresThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/maxresdefault.jpg`;
}

export function deriveSdThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/sddefault.jpg`;
}

export function deriveHqThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function deriveMqThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
}

export function extractVideoIdFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(/\/vi(?:_webp)?\/([^/?#]+)\/[^/?#]+(?:\?.*)?$/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function deriveSdFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/\/(maxresdefault|hq720|hqdefault|mqdefault|default)\.(jpg|webp)(\?.*)?$/i.test(url)) {
    return url.replace(
      /\/(maxresdefault|hq720|hqdefault|mqdefault|default)\.(jpg|webp)(\?.*)?$/i,
      '/sddefault.jpg$3'
    );
  }
  return null;
}

export function deriveHqFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/\/(maxresdefault|hq720|sddefault|mqdefault|default)\.(jpg|webp)(\?.*)?$/i.test(url)) {
    return url.replace(
      /\/(maxresdefault|hq720|sddefault|mqdefault|default)\.(jpg|webp)(\?.*)?$/i,
      '/hqdefault.jpg$3'
    );
  }
  return null;
}

export function deriveMqFromThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/\/(maxresdefault|hq720|sddefault|hqdefault|default)\.(jpg|webp)(\?.*)?$/i.test(url)) {
    return url.replace(
      /\/(maxresdefault|hq720|sddefault|hqdefault|default)\.(jpg|webp)(\?.*)?$/i,
      '/mqdefault.jpg$3'
    );
  }
  return null;
}

export function buildThumbnailCandidateList(
  thumbnailUrl?: string | null,
  hqThumbnailUrl?: string | null
): string[] {
  const primary = thumbnailUrl?.trim() || null;
  const secondary = hqThumbnailUrl?.trim() || null;
  const seed = primary ?? secondary;
  if (!seed) return [];

  const videoId = extractVideoIdFromThumbnailUrl(seed);
  const sdUrl = videoId ? deriveSdThumbnailUrl(videoId) : deriveSdFromThumbnailUrl(seed);
  const hqUrl = videoId ? deriveHqThumbnailUrl(videoId) : deriveHqFromThumbnailUrl(seed);
  const mqUrl = videoId ? deriveMqThumbnailUrl(videoId) : deriveMqFromThumbnailUrl(seed);

  const rawCandidates: Array<string | null | undefined> = [];
  if (primary) {
    rawCandidates.push(primary);
    if (/\/(sddefault)\.(jpg|webp)/i.test(primary)) {
      rawCandidates.push(secondary, hqUrl, mqUrl);
    } else if (/\/(hqdefault)\.(jpg|webp)/i.test(primary)) {
      rawCandidates.push(secondary, mqUrl);
    } else if (/\/(mqdefault)\.(jpg|webp)/i.test(primary)) {
      rawCandidates.push(secondary);
    } else {
      rawCandidates.push(sdUrl, secondary, hqUrl, mqUrl);
    }
  } else if (secondary) {
    rawCandidates.push(secondary, hqUrl, mqUrl);
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const url of rawCandidates) {
    if (!url) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    deduped.push(url);
  }
  return deduped;
}

export function getPartThumbnailUrls(part: YouTubePart): {
  thumbnailUrl: string | null;
  hqThumbnailUrl: string | null;
} {
  const primary =
    part.thumbnail_url || (part.video_id ? deriveMaxresThumbnailUrl(part.video_id) : null);
  const hq =
    part.hq_thumbnail_url ||
    (part.video_id ? deriveSdThumbnailUrl(part.video_id) : deriveSdFromThumbnailUrl(primary));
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
    (firstPart?.video_id ? deriveMaxresThumbnailUrl(firstPart.video_id) : null);
  const hq =
    episode.hq_thumbnail_url ??
    firstPart?.hq_thumbnail_url ??
    (firstPart?.video_id
      ? deriveSdThumbnailUrl(firstPart.video_id)
      : deriveSdFromThumbnailUrl(primary));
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

export interface ThumbnailImageProps {
  thumbnailUrl?: string | null;
  hqThumbnailUrl?: string | null;
  alt: string;
  badge?: string;
  placeholderTitle?: string;
  placeholderSubtitle?: string;
  formatId?: string;
  eraId?: string;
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
  formatId,
  eraId,
  className = '',
  fillContainer = false,
  compact = false,
  testId,
}: ThumbnailImageProps) {
  const candidates = useMemo(
    () => buildThumbnailCandidateList(thumbnailUrl, hqThumbnailUrl),
    [thumbnailUrl, hqThumbnailUrl]
  );

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(
    null
  );

  useEffect(() => {
    setCandidateIndex(0);
    setImgDimensions(null);
  }, [candidates]);

  const activeSrc = candidateIndex < candidates.length ? candidates[candidateIndex] : null;

  const advanceCandidate = () => {
    setImgDimensions(null);
    setCandidateIndex((prev) => prev + 1);
  };

  const handleLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    // Reject YouTube's grey 120x90 placeholder stub while avoiding jsdom naturalWidth === 0 false-positives
    if (img.naturalWidth > 0 && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
      advanceCandidate();
      return;
    }
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImgDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    }
  };

  const ratio =
    imgDimensions && imgDimensions.width > 0 && imgDimensions.height > 0
      ? imgDimensions.width / imgDimensions.height
      : null;
  const isFourByThree = ratio !== null && ratio < 1.5;

  const framingClass = fillContainer
    ? isFourByThree
      ? 'scale-[1.22] object-cover object-center'
      : 'object-cover object-center'
    : isFourByThree
      ? 'scale-[1.03] object-cover object-center'
      : 'object-cover object-center';

  const hasExplicitWidth = /(?:^|\s)(?:[a-z0-9-]+:)*w-(?!full\b)\S+/.test(className);
  const containerSizeClass = fillContainer
    ? hasExplicitWidth
      ? 'h-full'
      : 'w-full h-full'
    : hasExplicitWidth
      ? 'aspect-video'
      : 'aspect-video w-full';

  return (
    <div
      data-testid={testId}
      className={`${containerSizeClass} relative overflow-hidden bg-[#1B2E59] ${className}`}
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={handleLoad}
          onError={advanceCandidate}
          className={`w-full h-full block transition-transform duration-200 ${framingClass}`}
        />
      ) : (
        <MudoArchivalCover
          title={placeholderTitle ?? alt}
          subtitle={placeholderSubtitle}
          badge={badge}
          formatId={formatId}
          eraId={eraId}
          compact={compact}
          alt={alt}
        />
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
  const formatId = special.ontology.format[0];
  const eraId = special.era_id;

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
        formatId={formatId}
        eraId={eraId}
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
        formatId={formatId}
        eraId={eraId}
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
              formatId={formatId}
              eraId={eraId}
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
            formatId={formatId}
            eraId={eraId}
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
              formatId={formatId}
              eraId={eraId}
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
            formatId={formatId}
            eraId={eraId}
            fillContainer
            compact
          />
        </div>
      ))}
    </div>
  );
}
