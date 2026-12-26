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
    color: '#147A4B',
    bg: '#ECFDF3',
    border: '#B7EED1',
  },
  segmented_only: {
    label: '분할 재생목록',
    color: '#1D4ED8',
    bg: '#EFF6FF',
    border: '#BFDBFE',
  },
  partial_available: {
    label: '부분 업로드',
    color: '#A16207',
    bg: '#FEFCE8',
    border: '#FDE68A',
  },
  unavailable_on_youtube: {
    label: 'YouTube 미업로드',
    color: '#665E60',
    bg: '#F3F1EC',
    border: '#E4DFD3',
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
      className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap"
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
  ].filter(Boolean);

  return (
    <article
      data-testid={`episode-card-${episode.episode_id}`}
      className="group bg-white rounded-2xl border border-[#E4DFD3] hover:border-[#231F20]/45 overflow-hidden flex flex-col justify-between transition-colors"
    >
      <div>
        {/* Edge-to-Edge 16:9 HD Thumbnail */}
        <div className="relative">
          <button
            type="button"
            onClick={() => onOpenDetail(episode)}
            className="w-full block focus:outline-none"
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

          {/* Subtle Overlay: Date + Bookmark */}
          <div className="absolute bottom-2 left-2.5 pointer-events-none flex items-center gap-1">
            <span className="px-2 py-0.5 rounded bg-[#231F20]/85 text-[#FAF8F2] text-[10px] font-bold tabular-nums">
              {episode.air_date}
            </span>
            {linkPlan.isAvailable && (
              <span className="px-2 py-0.5 rounded bg-[#231F20]/85 text-[#FFCB05] text-[10px] font-bold tabular-nums">
                {linkPlan.totalVideos}편{durationLabel ? ` · ${durationLabel}` : ''}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onToggleBookmark(episode.episode_id)}
            aria-label={isBookmarked ? `${episode.title_ko} 찜 해제` : `${episode.title_ko} 찜하기`}
            aria-pressed={isBookmarked}
            data-testid={`bookmark-btn-${episode.episode_id}`}
            className={`absolute top-2 right-2 min-h-[38px] min-w-[38px] rounded-full backdrop-blur-sm flex items-center justify-center transition ${
              isBookmarked
                ? 'bg-[#FFCB05] text-[#231F20]'
                : 'bg-[#231F20]/70 text-white hover:bg-[#231F20]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Clean Editorial Body */}
        <div className="p-4 space-y-2">
          <button
            type="button"
            onClick={() => onOpenDetail(episode)}
            className="text-left w-full block space-y-1"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-extrabold text-[#4A3F42] tabular-nums">
                {formatEpisodeNumberLabel(episode)}
              </span>
              {eraLabel && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E8ECDA] text-[#3B4230]">
                  {eraLabel}
                </span>
              )}
            </div>
            <h3 className="text-[15px] font-extrabold text-[#231F20] leading-snug break-keep group-hover:text-[#9A6E00] transition-colors">
              {episode.title_ko}
            </h3>
            {specialTitle && specialTitle !== episode.title_ko && (
              <p className="text-[11px] font-bold text-[#855C00] truncate">
                특집 · {specialTitle}
              </p>
            )}
          </button>

          <p
            onClick={() => onOpenDetail(episode)}
            className="text-[12.5px] text-[#665E60] leading-relaxed line-clamp-2 cursor-pointer"
          >
            {episode.synopsis_ko}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <AvailabilityBadge status={episode.youtube.availability_status} />
            {watchStatus === 'watched' && (
              <span className="text-[11px] font-bold text-[#147A4B] bg-[#ECFDF3] px-2 py-0.5 rounded-md">
                시청 완료
              </span>
            )}
            {watchStatus === 'in_progress' && (
              <span className="text-[11px] font-bold text-[#231F20] bg-[#FFF7D6] px-2 py-0.5 rounded-md">
                시청 중
              </span>
            )}
            {previewTags.map((tagId) => (
              <span
                key={tagId}
                className="text-[11px] text-[#665E60] bg-[#F4F1E8] px-2 py-0.5 rounded-md font-medium"
              >
                #{tagLabelMap.get(tagId) ?? tagId}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="px-4 py-3 border-t border-[#EFECE3] flex items-center gap-1.5">
        {linkPlan.isAvailable && linkPlan.primaryUrl ? (
          linkPlan.batches.length > 1 && onOpenQueueSheet ? (
            <button
              type="button"
              onClick={() => onOpenQueueSheet(linkPlan, episode.title_ko)}
              className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-[#231F20] text-[#FFCB05] text-[12px] font-extrabold flex items-center justify-center gap-1.5"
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
              className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-[#231F20] hover:bg-[#3A3335] text-[#FFCB05] text-[12px] font-extrabold flex items-center justify-center gap-1.5 transition-colors"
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
            className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-[#F3F1EC] text-[#665E60] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-not-allowed"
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
          className={`min-h-[42px] px-2.5 rounded-xl border text-[12px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
            watchStatus === 'watched'
              ? 'bg-[#ECFDF3] border-[#B7EED1] text-[#147A4B]'
              : 'bg-white border-[#E4DFD3] text-[#231F20] hover:border-[#231F20]'
          }`}
        >
          {watchStatus === 'watched' ? (
            <CheckCircle2 className="w-4 h-4 text-[#147A4B] shrink-0" />
          ) : (
            <Circle className="w-4 h-4 text-[#665E60] shrink-0" />
          )}
          <span>{watchStatus === 'watched' ? '완료' : '봤어요'}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenDetail(episode)}
          data-testid={`detail-btn-${episode.episode_id}`}
          className="min-h-[42px] px-2.5 rounded-xl bg-[#FAF8F2] border border-[#E4DFD3] hover:border-[#231F20] text-[12px] font-bold text-[#231F20] shrink-0"
        >
          상세
        </button>
      </div>
    </article>
  );
}
