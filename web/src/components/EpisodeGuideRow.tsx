import { useMemo } from 'react';
import { Info, Play, Tv } from 'lucide-react';
import type {
  Episode,
  Era,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { AvailabilityBadge, formatDurationKo } from '../lib/formatters';
import { buildEpisodeLinkPlan, getSortedOriginalParts } from '../lib/youtubeLinker';
import { getEpisodeThumbnailUrls, ThumbnailImage } from './ThumbnailImage';

export interface EpisodeGuideRowProps {
  episode: Episode;
  special?: Special;
  era?: Era;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

function formatSeasonEpLabel(episode: Episode): string {
  if (episode.season_number === 1) {
    return `1기 ${episode.episode_number}화`;
  }
  if (episode.season_number === 2) {
    return `2기 ${episode.episode_number}화`;
  }
  return `본편 ${episode.episode_number}회`;
}

export function EpisodeGuideRow({
  episode,
  special,
  era,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: EpisodeGuideRowProps) {
  // Strictly use single-episode plan (never leak special_playlist_id)
  const plan = useMemo(() => buildEpisodeLinkPlan(episode, { urlMode }), [episode, urlMode]);
  const sortedParts = useMemo(() => getSortedOriginalParts(episode), [episode]);
  const thumb = useMemo(() => getEpisodeThumbnailUrls(episode), [episode]);

  const requiresBatchSheet = plan.batches.length > 1;
  const totalPartDurationSec = useMemo(
    () => sortedParts.reduce((sum, part) => sum + (part.duration_sec || 0), 0),
    [sortedParts]
  );
  const runtimeLabel = formatDurationKo(
    totalPartDurationSec > 0 ? totalPartDurationSec : (episode.runtime_min_est || 0) * 60
  );

  const isMultiPartSpecial = Boolean(
    special &&
      (special.episode_count >= 2 ||
        Boolean(special.entry_episode_id && !special.episode_ids.includes(special.entry_episode_id)))
  );
  const multiSpecialPartsCount = special
    ? special.entry_episode_id && !special.episode_ids.includes(special.entry_episode_id)
      ? Math.max(2, special.episode_ids.length + 1)
      : special.episode_count
    : 0;

  const displayGuests = useMemo(() => {
    const castSet = new Set(episode.cast_members.map((c) => c.trim()));
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of episode.guests ?? []) {
      const name = raw.trim();
      if (name && !castSet.has(name) && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
    return out;
  }, [episode.cast_members, episode.guests]);

  return (
    <article
      data-testid={`episode-card-${episode.episode_id}`}
      className="group px-3 sm:px-4 py-3.5 sm:py-4 hover:bg-[#1C1C1C] transition-colors flex flex-col md:flex-row md:items-center gap-3 sm:gap-4"
    >
      {/* Fixed Left Schedule Column: Global#, Season/Ep#, Air Date */}
      <div className="md:w-32 lg:w-36 shrink-0 flex flex-wrap md:flex-col items-baseline md:items-start justify-between md:justify-center gap-x-2.5 gap-y-0.5 tabular-nums">
        <div className="flex items-baseline gap-2 md:block">
          <span className="text-[14px] sm:text-[15px] font-black text-[#F5F2EB]">
            통산 {episode.global_number}화
          </span>
          <span className="text-[11.5px] font-semibold text-[#9A9A9A] md:block md:mt-0.5">
            {formatSeasonEpLabel(episode)}
          </span>
        </div>

        <div className="flex items-center gap-2 md:flex-col md:items-start md:gap-1 md:mt-1">
          <span className="text-[12px] font-semibold text-[#B3B3B3]">{episode.air_date}</span>
          {era && (
            <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-[2px] bg-[#242424] text-[#9A9A9A] text-[10px] font-semibold">
              {era.short_label}
            </span>
          )}
        </div>
      </div>

      {/* 16:9 Thumbnail */}
      <button
        type="button"
        onClick={() => onOpenDetail(episode)}
        aria-label={`${episode.title_ko} 상세 정보 보기`}
        className="w-full sm:w-44 md:w-48 shrink-0 rounded-[4px] overflow-hidden bg-[#141414] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer block text-left"
      >
        <ThumbnailImage
          thumbnailUrl={thumb.thumbnailUrl ?? special?.thumbnail_url}
          hqThumbnailUrl={thumb.hqThumbnailUrl}
          alt={`${episode.title_ko} 썸네일`}
          badge={`${episode.global_number}화`}
          placeholderTitle={episode.title_ko}
          placeholderSubtitle={episode.air_date}
          formatId={episode.ontology.format[0] ?? special?.ontology.format[0]}
          eraId={episode.era_id}
          className="rounded-[4px] group-hover:scale-[1.02] transition-transform duration-200"
        />
      </button>

      {/* Center Body: Title, Special Badge, 2-Line Synopsis, Full Cast & Guests, Part/Runtime */}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] sm:text-[16px] font-extrabold text-[#F5F2EB] leading-snug break-keep">
            {episode.title_ko}
          </h3>
          {isMultiPartSpecial && special && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] bg-[#E50914]/15 border border-[#E50914]/35 text-[#FF8086] text-[10.5px] font-bold whitespace-nowrap">
              {special.title_ko} · {multiSpecialPartsCount}부작
            </span>
          )}
        </div>

        {(episode.synopsis_ko || special?.summary_ko) && (
          <p className="text-[12.5px] sm:text-[13px] text-[#B3B3B3] leading-relaxed line-clamp-2 break-keep">
            {episode.synopsis_ko || special?.summary_ko}
          </p>
        )}

        {/* Full Cast (0% omission) + Guests */}
        <div className="space-y-0.5 pt-0.5">
          {episode.cast_members.length > 0 && (
            <p
              data-testid={`episode-cast-${episode.episode_id}`}
              className="text-[12px] text-[#D4D4D4] leading-relaxed break-keep"
            >
              <span className="text-[#808080] font-semibold mr-1.5">출연</span>
              {episode.cast_members.join(', ')}
            </p>
          )}
          {displayGuests.length > 0 && (
            <p className="text-[11.5px] text-[#9E9E9E] leading-relaxed break-keep">
              <span className="text-[#808080] font-semibold mr-1.5">게스트</span>
              {displayGuests.join(', ')}
            </p>
          )}
        </div>

        <p className="text-[11.5px] text-[#808080] tabular-nums">
          {sortedParts.length > 0
            ? `원본 ${sortedParts.length}편${runtimeLabel ? ` · ${runtimeLabel}` : ''}`
            : runtimeLabel
              ? `방영 분량 약 ${runtimeLabel}`
              : '원본 영상 미등록'}
        </p>
      </div>

      {/* Right Action Column */}
      <div className="flex md:flex-col items-center md:items-end justify-between md:justify-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-[rgba(245,242,235,0.06)] shrink-0 md:w-36">
        <AvailabilityBadge status={episode.youtube.availability_status} />

        <div className="flex items-center gap-1.5 w-auto md:w-full justify-end">
          {plan.isAvailable && plan.primaryUrl ? (
            requiresBatchSheet ? (
              <button
                type="button"
                onClick={() => onOpenQueueSheet(plan, episode.title_ko)}
                data-testid={`episode-play-${episode.episode_id}`}
                className="min-w-0 md:flex-1 min-h-[36px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="truncate">재생</span>
              </button>
            ) : (
              <a
                href={plan.primaryUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`episode-play-${episode.episode_id}`}
                className="min-w-0 md:flex-1 min-h-[36px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="truncate">재생</span>
              </a>
            )
          ) : (
            <span
              data-testid={`episode-play-${episode.episode_id}`}
              className="min-w-0 md:flex-1 min-h-[36px] px-3 rounded-[4px] bg-[#242424] text-[#808080] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <Tv className="w-3.5 h-3.5 shrink-0" />
              <span>미등록</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => onOpenDetail(episode)}
            data-testid={`detail-btn-${episode.episode_id}`}
            aria-label={`${episode.title_ko} 상세 정보`}
            className="min-h-[36px] px-3 rounded-[4px] bg-[#2A2A2A] hover:bg-[#3A3A3A] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>상세</span>
          </button>
        </div>
      </div>
    </article>
  );
}

export default EpisodeGuideRow;
