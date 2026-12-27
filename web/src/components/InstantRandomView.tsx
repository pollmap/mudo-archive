import { useEffect, useRef, useState } from 'react';
import { Dices, Info, Play, Shuffle } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  MoodRecommendation,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { createShuffleBag, type ShuffleBag } from '../lib/randomPicker';
import { buildUnitLinkPlan } from '../lib/seriesEntry';
import {
  MOOD_PRESETS,
  getCandidatesForMood,
  toMoodRecommendation,
} from '../lib/tasteEngine';
import { AvailabilityBadge } from '../lib/formatters';
import { ERA_META, FORMAT_META } from './BrandAssets';
import {
  ThumbnailImage,
  getEpisodeThumbnailUrls,
  getSpecialPreviewThumbnails,
} from './ThumbnailImage';

export interface InstantRandomViewProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const PICKS_PER_SHUFFLE = 6;

interface BagEntry {
  bag: ShuffleBag;
  poolCount: number;
}

interface RandomViewSessionState {
  presetId: string;
  onlyOriginalFull: boolean;
  recommendations: MoodRecommendation[];
  poolCount: number;
}

const sessionBagCache = new WeakMap<ArchiveDataset, Map<string, BagEntry>>();
const sessionViewState = new WeakMap<ArchiveDataset, RandomViewSessionState>();

function getBagMapForDataset(dataset: ArchiveDataset): Map<string, BagEntry> {
  let map = sessionBagCache.get(dataset);
  if (!map) {
    map = new Map<string, BagEntry>();
    sessionBagCache.set(dataset, map);
  }
  return map;
}

function drawFromSessionBag(
  dataset: ArchiveDataset,
  targetPresetId: string,
  fullOnly: boolean
): { recommendations: MoodRecommendation[]; poolCount: number } {
  const map = getBagMapForDataset(dataset);
  const cacheKey = `${targetPresetId}:${fullOnly ? 'full' : 'all'}`;
  let entry = map.get(cacheKey);
  if (!entry) {
    const candidates = getCandidatesForMood(dataset, targetPresetId, {
      onlyOriginalFull: fullOnly,
    });
    entry = {
      bag: createShuffleBag(candidates),
      poolCount: candidates.length,
    };
    map.set(cacheKey, entry);
  }

  const recommendations = entry.bag
    .drawMany(PICKS_PER_SHUFFLE)
    .map((unit) => toMoodRecommendation(unit, dataset));

  return {
    recommendations,
    poolCount: entry.poolCount,
  };
}

function getOrInitSessionState(dataset: ArchiveDataset): RandomViewSessionState {
  const existing = sessionViewState.get(dataset);
  if (existing) {
    return existing;
  }
  const initialDraw = drawFromSessionBag(dataset, 'all', true);
  const state: RandomViewSessionState = {
    presetId: 'all',
    onlyOriginalFull: true,
    recommendations: initialDraw.recommendations,
    poolCount: initialDraw.poolCount,
  };
  sessionViewState.set(dataset, state);
  return state;
}

export function InstantRandomView({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: InstantRandomViewProps) {
  const initialSession = getOrInitSessionState(dataset);

  const [presetId, setPresetId] = useState<string>(initialSession.presetId);
  const [onlyOriginalFull, setOnlyOriginalFull] = useState<boolean>(
    initialSession.onlyOriginalFull
  );
  const [recommendations, setRecommendations] = useState<MoodRecommendation[]>(
    initialSession.recommendations
  );
  const [poolCount, setPoolCount] = useState<number>(initialSession.poolCount);
  const [shuffleTick, setShuffleTick] = useState<number>(0);

  const datasetRef = useRef<ArchiveDataset>(dataset);

  const commitDraw = (nextPresetId: string, nextOnlyFull: boolean) => {
    const drawn = drawFromSessionBag(dataset, nextPresetId, nextOnlyFull);
    setPresetId(nextPresetId);
    setOnlyOriginalFull(nextOnlyFull);
    setRecommendations(drawn.recommendations);
    setPoolCount(drawn.poolCount);
    setShuffleTick((t) => t + 1);
    sessionViewState.set(dataset, {
      presetId: nextPresetId,
      onlyOriginalFull: nextOnlyFull,
      recommendations: drawn.recommendations,
      poolCount: drawn.poolCount,
    });
  };

  useEffect(() => {
    if (datasetRef.current !== dataset) {
      datasetRef.current = dataset;
      const restored = getOrInitSessionState(dataset);
      setPresetId(restored.presetId);
      setOnlyOriginalFull(restored.onlyOriginalFull);
      setRecommendations(restored.recommendations);
      setPoolCount(restored.poolCount);
      setShuffleTick((t) => t + 1);
    }
  }, [dataset]);

  const handleSelectPreset = (nextPresetId: string) => {
    commitDraw(nextPresetId, onlyOriginalFull);
  };

  const handleToggleOnlyFull = () => {
    commitDraw(presetId, !onlyOriginalFull);
  };

  const handleReshuffle = () => {
    commitDraw(presetId, onlyOriginalFull);
  };

  const activePreset = MOOD_PRESETS.find((p) => p.id === presetId);
  const drawnCount = Math.min(PICKS_PER_SHUFFLE, recommendations.length);

  return (
    <section
      data-testid="instant-random-view"
      className="px-4 sm:px-8 lg:px-12 pt-5 sm:pt-7 pb-12 max-w-[1600px] mx-auto space-y-5"
    >
      {/* Top Header & Primary Shuffle Action */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[rgba(245,242,235,0.12)]">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] uppercase text-[#E50914]">
            <Dices className="w-3.5 h-3.5" />
            <span>1클릭 랜덤 셔플</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
            지금 바로 1클릭 랜덤
          </h1>
          <p className="text-[13px] text-[#B3B3B3]">
            분위기만 고르거나 바로 섞어보세요. 시대와 포맷이 한쪽에 쏠리지 않게 겹치지 않는 조합을 뽑습니다.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handleToggleOnlyFull}
            data-testid="random-only-full-toggle"
            aria-pressed={onlyOriginalFull}
            className={`min-h-[44px] px-4 rounded-[4px] text-[13px] font-semibold transition-colors cursor-pointer ${
              onlyOriginalFull
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'bg-[#1D1D1D] text-[#D2D2D2] hover:bg-[#2A2A2A] hover:text-white'
            }`}
          >
            원본 완편만
          </button>

          <button
            type="button"
            onClick={handleReshuffle}
            data-testid="reshuffle-mood-btn"
            className="min-h-[44px] px-5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[14px] font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
            <span>다시 섞기</span>
          </button>
        </div>
      </div>

      {/* 1-Click Mood Chips + Pool Diversity Context */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="분위기 · 테마 선택"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {MOOD_PRESETS.map((preset) => {
            const active = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                data-testid={`mood-preset-${preset.id}`}
                aria-pressed={active}
                className={`min-h-[40px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F5F2EB] text-[#141414] font-bold'
                    : 'bg-[#1B1B1B] text-[#D2D2D2] hover:bg-[#282828] hover:text-white'
                }`}
              >
                {preset.label_ko}
              </button>
            );
          })}
        </div>

        <p className="text-[12px] text-[#B3B3B3] tabular-nums shrink-0">
          {activePreset ? `${activePreset.label_ko} · ` : ''}
          후보 <strong className="text-[#F5F2EB] font-bold">{poolCount}</strong>편
          {drawnCount > 0 ? ` · 중복 없이 ${drawnCount}편 추출` : ''}
        </p>
      </div>

      {/* 6 Animated Recommendation Cards */}
      {recommendations.length === 0 ? (
        <div className="bg-[#181818] border-y border-[rgba(245,242,235,0.10)] p-8 text-center space-y-3">
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            선택한 조건에 맞는 재생 가능한 편이 없습니다.
          </p>
          <p className="text-[13px] text-[#8E8E8E]">
            전체 랜덤으로 돌리거나 원본 완편만 필터를 꺼서 더 많은 회차를 확인해 보세요.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => handleSelectPreset('all')}
              className="min-h-[40px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[13px] font-bold cursor-pointer"
            >
              전체 랜덤 보기
            </button>
            {onlyOriginalFull && (
              <button
                type="button"
                onClick={handleToggleOnlyFull}
                className="min-h-[40px] px-4 rounded-[4px] bg-[#2A2A2A] text-white text-[13px] font-semibold cursor-pointer"
              >
                부분 업로드 포함
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {recommendations.map((rec, idx) => {
            const plan = buildUnitLinkPlan(rec.unit, urlMode, dataset);
            const episodeThumb = getEpisodeThumbnailUrls(rec.entryEpisode);
            const fallbackPreview =
              !episodeThumb.thumbnailUrl && rec.special
                ? getSpecialPreviewThumbnails(rec.special, rec.orderedArc)[0]
                : undefined;
            const isMultiBatch = plan.isAvailable && plan.batches.length > 1;
            const isMultiEpisodeSpecial = rec.kind === 'special' && rec.orderedArc.length >= 2;
            const episodeCountLabel = isMultiEpisodeSpecial
              ? `총 ${rec.orderedArc.length}화`
              : `통산 ${rec.entryEpisode.global_number}화`;

            const formatMeta = rec.unit.primaryFormat
              ? FORMAT_META[rec.unit.primaryFormat]
              : undefined;
            const eraMeta = rec.unit.eraId ? ERA_META[rec.unit.eraId] : undefined;

            return (
              <article
                key={`${shuffleTick}-${rec.id}`}
                data-testid={`random-rec-card-${idx + 1}`}
                style={{ animationDelay: `${idx * 45}ms` }}
                className="nf-card-enter group bg-[#181818] border-b border-[rgba(245,242,235,0.10)] rounded-[4px] overflow-hidden flex flex-col transition-colors duration-200 hover:bg-[#202020]"
              >
                {/* Clean Single 16:9 Thumbnail */}
                <button
                  type="button"
                  onClick={() => onOpenDetail(rec.entryEpisode)}
                  className="relative w-full text-left overflow-hidden cursor-pointer focus:outline-none"
                  aria-label={`${rec.title_ko} 상세 정보 보기`}
                >
                  <ThumbnailImage
                    thumbnailUrl={
                      episodeThumb.thumbnailUrl ??
                      rec.special?.thumbnail_url ??
                      fallbackPreview?.thumbnailUrl
                    }
                    hqThumbnailUrl={episodeThumb.hqThumbnailUrl ?? fallbackPreview?.hqThumbnailUrl}
                    alt={rec.title_ko}
                    badge={isMultiEpisodeSpecial ? `${rec.orderedArc.length}화` : undefined}
                    placeholderTitle={rec.title_ko}
                    placeholderSubtitle={rec.yearLabel}
                    formatId={rec.unit.primaryFormat}
                    eraId={rec.unit.eraId}
                  />
                  {isMultiEpisodeSpecial && (
                    <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-black/75 backdrop-blur-sm">
                      <span className="text-[10px] font-black text-[#E50914] leading-none">N</span>
                      <span className="text-[10px] font-bold text-[#F5F2EB] leading-none tabular-nums">
                        {rec.orderedArc.length}화
                      </span>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#181818] to-transparent"
                  />
                </button>

                {/* Body */}
                <div className="p-4 pt-2.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[12px] text-[#B3B3B3] tabular-nums min-w-0 flex-wrap">
                        <span className="font-bold text-[#F5F2EB]">{rec.yearLabel}</span>
                        <span className="text-[#808080]">·</span>
                        <span>{episodeCountLabel}</span>
                        {eraMeta && (
                          <span className="px-1.5 py-0.5 rounded-[2px] bg-[rgba(245,242,235,0.06)] text-[10px] font-semibold text-[#D2D2D2]">
                            {eraMeta.shortCode}
                          </span>
                        )}
                        {formatMeta && (
                          <span
                            className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-bold"
                            style={{
                              backgroundColor: formatMeta.softBg,
                              color: formatMeta.color,
                            }}
                          >
                            {formatMeta.shortKo}
                          </span>
                        )}
                      </div>
                      <AvailabilityBadge status={rec.availability_status} />
                    </div>

                    <h2 className="text-[16px] font-extrabold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
                      {rec.title_ko}
                    </h2>

                    <p className="text-[13px] text-[#B3B3B3] line-clamp-2 leading-relaxed break-keep">
                      {rec.summary_ko || `${rec.entryEpisode.air_date} 방영`}
                    </p>

                    {rec.castMembers.length > 0 && (
                      <p
                        data-testid={`random-rec-cast-${idx + 1}`}
                        className="text-[12px] text-[#808080] leading-snug"
                      >
                        {rec.castMembers.join(' · ')}
                      </p>
                    )}
                  </div>

                  {/* Netflix CTA Row */}
                  <div className="flex items-center gap-2 pt-2 border-t border-[rgba(245,242,235,0.08)]">
                    {plan.isAvailable && plan.primaryUrl ? (
                      isMultiBatch ? (
                        <button
                          type="button"
                          onClick={() => onOpenQueueSheet(plan, rec.title_ko)}
                          data-testid={`random-rec-launch-${idx + 1}`}
                          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current shrink-0" />
                          <span className="truncate">바로 재생 ({plan.batches.length}묶음)</span>
                        </button>
                      ) : (
                        <a
                          href={plan.primaryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`random-rec-launch-${idx + 1}`}
                          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Play className="w-4 h-4 fill-current shrink-0" />
                          <span className="truncate">바로 재생</span>
                        </a>
                      )
                    ) : (
                      <span className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-[#262626] text-[#808080] text-[12px] font-semibold inline-flex items-center justify-center">
                        YouTube 미등록
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenDetail(rec.entryEpisode)}
                      data-testid={`random-rec-detail-${idx + 1}`}
                      className="min-h-[40px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#343434] text-[#F5F2EB] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    >
                      <Info className="w-4 h-4" />
                      <span>상세 보기</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default InstantRandomView;
