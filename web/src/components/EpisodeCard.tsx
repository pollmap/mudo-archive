import { Bookmark, CheckCircle2, Circle, ExternalLink, Play, Tv } from 'lucide-react';
import type {
  AvailabilityStatus,
  Episode,
  OntologyConfig,
  WatchStatus,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

export const AVAILABILITY_META: Record<
  AvailabilityStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  full_available: {
    label: '원본 완편',
    color: '#157347',
    bg: '#ECFDF3',
    border: '#ABEFC6',
  },
  segmented_only: {
    label: '분할 재생목록',
    color: '#1D4ED8',
    bg: '#EFF6FF',
    border: '#BFDBFE',
  },
  partial_available: {
    label: '부분 업로드',
    color: '#B45309',
    bg: '#FFFBEB',
    border: '#FDE68A',
  },
  unavailable_on_youtube: {
    label: 'YouTube 미업로드',
    color: '#6B7280',
    bg: '#F3F4F6',
    border: '#E5E7EB',
  },
};

export function formatDurationKo(totalSec: number): string {
  if (!totalSec || totalSec <= 0) return '';
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${mins}분`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}시간 ${rem}분` : `${hrs}시간`;
}

export function formatEpisodeNumberLabel(episode: Episode): string {
  if (episode.season_number === 1) {
    return `1기 ${episode.episode_number}화 · 통산 ${episode.global_number}화`;
  }
  if (episode.season_number === 2) {
    return `2기 ${episode.episode_number}화 · 통산 ${episode.global_number}화`;
  }
  return `본편 ${episode.episode_number}회 · 통산 ${episode.global_number}화`;
}

export function buildOntologyLabelMap(ontology: OntologyConfig): Map<string, string> {
  const map = new Map<string, string>();
  const groups = [
    ontology.axes.format,
    ontology.axes.themes,
    ontology.axes.members_focus,
    ontology.axes.mood,
    ontology.axes.viewing_context,
    ontology.axes.intensity,
  ];
  for (const group of groups) {
    for (const item of group) {
      map.set(item.id, item.label_ko);
    }
  }
  return map;
}

export function AvailabilityBadge({ status }: { status: AvailabilityStatus }) {
  const meta = AVAILABILITY_META[status];
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap"
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        borderColor: meta.border,
      }}
    >
      {meta.label}
    </span>
  );
}

interface EpisodeCardProps {
  episode: Episode;
  eraLabel?: string;
  specialTitle?: string;
  watchStatus: WatchStatus;
  isBookmarked: boolean;
  urlMode: YouTubeUrlMode;
  tagLabelMap: Map<string, string>;
  onOpenDetail: (episode: Episode) => void;
  onToggleWatched: (episode: Episode) => void;
  onToggleBookmark: (episodeId: string) => void;
  onOpenQueueSheet?: (plan: YouTubeLinkPlan, title: string) => void;
}

export default function EpisodeCard({
  episode,
  eraLabel,
  specialTitle,
  watchStatus,
  isBookmarked,
  urlMode,
  tagLabelMap,
  onOpenDetail,
  onToggleWatched,
  onToggleBookmark,
  onOpenQueueSheet,
}: EpisodeCardProps) {
  const linkPlan = buildEpisodeLinkPlan(episode, { urlMode });
  const totalSec = episode.youtube.parts.reduce((sum, p) => sum + (p.duration_sec || 0), 0);
  const durationLabel = formatDurationKo(totalSec);
  const { thumbnailUrl, hqThumbnailUrl } = getEpisodeThumbnailUrls(episode);

  const previewTags = [
    ...episode.ontology.format.slice(0, 1),
    ...episode.ontology.mood.slice(0, 1),
    ...episode.ontology.themes.slice(0, 1),
  ].filter(Boolean);

  return (
    <article
      data-testid={`episode-card-${episode.episode_id}`}
      className="bg-white rounded-xl border border-[#E4E1D8] p-3.5 transition-colors hover:border-[#1B2E59]/30"
    >
      {/* 16:9 Thumbnail */}
      <button
        type="button"
        onClick={() => onOpenDetail(episode)}
        className="w-full block mb-2.5 rounded-lg overflow-hidden border border-[#E4E1D8]"
        aria-label={`${episode.title_ko} 상세 보기`}
      >
        <ThumbnailImage
          thumbnailUrl={thumbnailUrl}
          hqThumbnailUrl={hqThumbnailUrl}
          alt={`${episode.title_ko} 썸네일`}
          badge={`통산 ${episode.global_number}화`}
          placeholderTitle={episode.title_ko}
          placeholderSubtitle={episode.air_date}
          formatId={episode.ontology.format[0]}
          eraId={episode.era_id}
          testId={`episode-thumb-${episode.episode_id}`}
        />
      </button>

      {/* Top metadata row */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenDetail(episode)}
          className="text-left min-w-0 flex-1 min-h-[44px] flex flex-col justify-center"
        >
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="text-[11px] font-bold text-[#1B2E59] tabular-nums">
              {formatEpisodeNumberLabel(episode)}
            </span>
            <span className="text-[11px] text-[#5A5D66] tabular-nums">{episode.air_date}</span>
            {eraLabel && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F6F5F0] text-[#5A5D66] border border-[#E4E1D8]">
                {eraLabel}
              </span>
            )}
          </div>
          <h3 className="text-[15px] font-bold text-[#141519] leading-snug break-keep">
            {episode.title_ko}
          </h3>
          {specialTitle && specialTitle !== episode.title_ko && (
            <p className="text-[11px] font-medium text-[#1B2E59]/80 mt-0.5 truncate">
              특집 · {specialTitle}
            </p>
          )}
        </button>

        <button
          type="button"
          onClick={() => onToggleBookmark(episode.episode_id)}
          aria-label={isBookmarked ? `${episode.title_ko} 찜 해제` : `${episode.title_ko} 찜하기`}
          aria-pressed={isBookmarked}
          data-testid={`bookmark-btn-${episode.episode_id}`}
          className={`min-h-[44px] min-w-[44px] rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
            isBookmarked
              ? 'bg-[#FEF6DC] border-[#F4B400] text-[#B45309]'
              : 'bg-[#F6F5F0] border-[#E4E1D8] text-[#5A5D66] hover:text-[#141519]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-[#F4B400] text-[#B45309]' : ''}`} />
        </button>
      </div>

      {/* Synopsis */}
      <p
        onClick={() => onOpenDetail(episode)}
        className="mt-1.5 text-[13px] text-[#5A5D66] leading-relaxed line-clamp-2 cursor-pointer"
      >
        {episode.synopsis_ko}
      </p>

      {/* Availability & Ontology Badges */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <AvailabilityBadge status={episode.youtube.availability_status} />
        {linkPlan.isAvailable && (
          <span className="text-[11px] text-[#5A5D66] bg-[#F6F5F0] px-2 py-0.5 rounded border border-[#E4E1D8] tabular-nums">
            {linkPlan.totalVideos}편{durationLabel ? ` · ${durationLabel}` : ''}
          </span>
        )}
        {watchStatus === 'watched' && (
          <span className="text-[11px] font-semibold text-[#157347] bg-[#ECFDF3] px-2 py-0.5 rounded border border-[#ABEFC6]">
            시청 완료
          </span>
        )}
        {watchStatus === 'in_progress' && (
          <span className="text-[11px] font-semibold text-[#1B2E59] bg-[#E9EEF7] px-2 py-0.5 rounded border border-[#C7D6F0]">
            시청 중
          </span>
        )}
        {previewTags.map((tagId) => (
          <span
            key={tagId}
            className="text-[11px] text-[#5A5D66] bg-[#F6F5F0] px-2 py-0.5 rounded"
          >
            #{tagLabelMap.get(tagId) ?? tagId}
          </span>
        ))}
      </div>

      {/* Action Bar */}
      <div className="mt-3 pt-2.5 border-t border-[#E4E1D8]/70 flex items-center gap-1.5">
        {linkPlan.isAvailable && linkPlan.primaryUrl ? (
          linkPlan.batches.length > 1 && onOpenQueueSheet ? (
            <button
              type="button"
              onClick={() => onOpenQueueSheet(linkPlan, episode.title_ko)}
              className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-lg bg-[#1B2E59] text-white text-[12px] font-semibold flex items-center justify-center gap-1 active:opacity-90"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="truncate">YouTube 큐 열기</span>
            </button>
          ) : (
            <a
              href={linkPlan.primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`yt-launch-${episode.episode_id}`}
              className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-lg bg-[#1B2E59] text-white text-[12px] font-semibold flex items-center justify-center gap-1 hover:bg-[#142244] active:opacity-90"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="truncate">
                {linkPlan.level === 1 ? '재생목록 보기' : 'YouTube 보기'}
              </span>
              <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
            </a>
          )
        ) : (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-lg bg-[#F3F4F6] text-[#6B7280] text-[12px] font-medium flex items-center justify-center gap-1 border border-[#E5E7EB] cursor-not-allowed"
          >
            <Tv className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">원본 미등록</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleWatched(episode)}
          aria-pressed={watchStatus === 'watched'}
          data-testid={`watch-toggle-${episode.episode_id}`}
          className={`min-h-[44px] px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-1 shrink-0 transition-colors ${
            watchStatus === 'watched'
              ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#157347]'
              : 'bg-white border-[#E4E1D8] text-[#141519] hover:bg-[#F6F5F0]'
          }`}
        >
          {watchStatus === 'watched' ? (
            <CheckCircle2 className="w-4 h-4 text-[#157347] shrink-0" />
          ) : (
            <Circle className="w-4 h-4 text-[#5A5D66] shrink-0" />
          )}
          <span>{watchStatus === 'watched' ? '완료' : '봤어요'}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenDetail(episode)}
          data-testid={`detail-btn-${episode.episode_id}`}
          className="min-h-[44px] px-2.5 rounded-lg bg-[#F6F5F0] border border-[#E4E1D8] text-[12px] font-semibold text-[#141519] hover:bg-[#EDEAE1] shrink-0"
        >
          상세
        </button>
      </div>
    </article>
  );
}
