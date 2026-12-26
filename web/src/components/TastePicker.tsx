import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  ListVideo,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  TasteQuestion,
  TasteSelection,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getPlaylistById } from '../lib/dataLoader';
import { buildTasteRecommendationQueue, recommendByTaste } from '../lib/tasteEngine';
import { getSpecialCastMembers, resolveSpecialEntry } from '../lib/seriesEntry';
import {
  getEpisodeWatchStatus,
  getNextUnwatchedPartIndex,
  getWatchedEpisodeIdSet,
  getWatchedPartKeySet,
} from '../lib/watchStore';
import { buildEpisodeLinkPlan, buildSpecialLinkPlan } from '../lib/youtubeLinker';
import { AvailabilityBadge, buildOntologyLabelMap } from './EpisodeCard';
import {
  SpecialThumbnailCollage,
  ThumbnailImage,
  getEpisodeThumbnailUrls,
} from './ThumbnailImage';

interface TastePickerProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const FALLBACK_Q5: TasteQuestion = {
  question_id: 'q5_filters',
  step_order: 5,
  prompt_ko: '시청 필터 조건을 골라주세요',
  multi_select: true,
  options: [
    {
      option_id: 'exclude_watched',
      label_ko: '이미 본 화 제외하기',
      hint_ko: '내 시청 기록에서 완료 표시한 에피소드를 건너뜁니다',
      tag_weights: {},
    },
    {
      option_id: 'original_full_only',
      label_ko: 'YouTube 원본 완편만 추천',
      hint_ko: '공식 원본 전편이 확인된 회차·특집만 추립니다',
      tag_weights: {},
    },
  ],
};

export default function TastePicker({
  dataset,
  watchState,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: TastePickerProps) {
  const questions = useMemo(() => {
    const sorted = [...dataset.ontology.taste_questions].sort(
      (a, b) => a.step_order - b.step_order
    );
    const hasFilterStep = sorted.some((q) => q.question_id === 'q5_filters');
    return hasFilterStep ? sorted : [...sorted, FALLBACK_Q5];
  }, [dataset.ontology.taste_questions]);

  const [stepIndex, setStepIndex] = useState(0);
  const [showResults, setShowResults] = useState(false);
  const [selection, setSelection] = useState<TasteSelection>({
    answers: {},
    excludeWatched: true,
    onlyOriginalFull: false,
  });

  const tagLabelMap = useMemo(() => buildOntologyLabelMap(dataset.ontology), [dataset.ontology]);
  const watchedEpisodeIdSet = useMemo(() => getWatchedEpisodeIdSet(watchState), [watchState]);
  const watchedPartKeySet = useMemo(() => getWatchedPartKeySet(watchState), [watchState]);

  const recommendations = useMemo(() => {
    if (!showResults) return [];
    return recommendByTaste(dataset, selection, watchState, { limit: 5 });
  }, [showResults, dataset, selection, watchState]);

  const unwatchedQueuePlan = useMemo(() => {
    if (!showResults || recommendations.length === 0) return null;
    return buildTasteRecommendationQueue(recommendations, watchState, {
      excludeWatched: true,
      urlMode,
    });
  }, [showResults, recommendations, watchState, urlMode]);

  const currentQuestion = questions[stepIndex];
  const isFilterStep = currentQuestion?.question_id === 'q5_filters';

  const handleSelectOption = (question: TasteQuestion, optionId: string) => {
    if (question.question_id === 'q5_filters') {
      if (optionId === 'exclude_watched') {
        setSelection((prev) => ({ ...prev, excludeWatched: !prev.excludeWatched }));
      } else if (optionId === 'original_full_only') {
        setSelection((prev) => ({ ...prev, onlyOriginalFull: !prev.onlyOriginalFull }));
      }
      return;
    }

    if (question.multi_select) {
      setSelection((prev) => {
        const existing = prev.answers[question.question_id] ?? [];
        const exists = existing.includes(optionId);
        const updated = exists
          ? existing.filter((id) => id !== optionId)
          : [...existing, optionId];
        return {
          ...prev,
          answers: {
            ...prev.answers,
            [question.question_id]: updated,
          },
        };
      });
      return;
    }

    // Single select -> record answer and advance step smoothly
    setSelection((prev) => ({
      ...prev,
      answers: {
        ...prev.answers,
        [question.question_id]: [optionId],
      },
    }));

    if (stepIndex < questions.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      setShowResults(true);
    }
  };

  const handleReset = () => {
    setSelection({
      answers: {},
      excludeWatched: true,
      onlyOriginalFull: false,
    });
    setStepIndex(0);
    setShowResults(false);
  };

  if (showResults) {
    return (
      <div className="space-y-4 max-w-[820px] mx-auto" data-testid="taste-results-view">
        {/* Top Summary & Filter Toggles */}
        <section className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold text-[#F5C518] flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                <span>취향 분석 완료 · 상위 {recommendations.length}선</span>
              </span>
              <h2 className="text-[17px] font-extrabold text-white mt-0.5">
                오늘 볼 무한도전 추천
              </h2>
            </div>

            <button
              type="button"
              onClick={handleReset}
              data-testid="taste-restart-btn"
              className="min-h-[44px] px-3 rounded-lg bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white flex items-center gap-1 shrink-0 transition"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#F5C518]" />
              <span>다시 고르기</span>
            </button>
          </div>

          {/* Live Filter Toggles on Results */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({ ...prev, excludeWatched: !prev.excludeWatched }))
              }
              data-testid="taste-result-exclude-watched"
              aria-pressed={selection.excludeWatched}
              className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 transition ${
                selection.excludeWatched
                  ? 'bg-[#E50914] border-[#E50914] text-white'
                  : 'bg-[#232323] border-white/15 text-[#B3B3B3]'
              }`}
            >
              {selection.excludeWatched ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Circle className="w-4 h-4" />
              )}
              <span>이미 본 화 제외</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({ ...prev, onlyOriginalFull: !prev.onlyOriginalFull }))
              }
              data-testid="taste-result-only-full"
              aria-pressed={selection.onlyOriginalFull}
              className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 transition ${
                selection.onlyOriginalFull
                  ? 'bg-[#46D369]/15 border-[#46D369] text-[#46D369]'
                  : 'bg-[#232323] border-white/15 text-[#B3B3B3]'
              }`}
            >
              {selection.onlyOriginalFull ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Circle className="w-4 h-4" />
              )}
              <span>원본 완편만</span>
            </button>
          </div>

          {/* Launch Full Unwatched Recommendation Queue */}
          {unwatchedQueuePlan && unwatchedQueuePlan.isAvailable && unwatchedQueuePlan.primaryUrl && (
            <div className="pt-1 flex items-center gap-2">
              {unwatchedQueuePlan.batches.length > 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenQueueSheet(unwatchedQueuePlan, '취향 추천 안 본 화 큐')
                  }
                  data-testid="taste-queue-launch-btn"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F5C518] text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span className="truncate">
                    추천 안 본 화 큐 열기 ({unwatchedQueuePlan.totalVideos}편)
                  </span>
                </button>
              ) : (
                <a
                  href={unwatchedQueuePlan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="taste-queue-launch-link"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F5C518] text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span className="truncate">
                    추천 안 본 화 큐 열기 ({unwatchedQueuePlan.totalVideos}편)
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </a>
              )}

              <button
                type="button"
                onClick={() =>
                  onOpenQueueSheet(unwatchedQueuePlan, '취향 추천 안 본 화 큐')
                }
                data-testid="taste-queue-sheet-btn"
                className="min-h-[44px] px-3 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white shrink-0 transition"
              >
                큐 · 복사
              </button>
            </div>
          )}
        </section>

        {/* Ranked Recommendations */}
        {recommendations.map((rec, idx) => {
          const isMultiSpecial = rec.kind === 'special' && Boolean(rec.special);
          const orderedArc =
            isMultiSpecial && rec.special
              ? rec.specialEpisodes ?? rec.episodes
              : rec.episodes;
          const resolution =
            isMultiSpecial && rec.special
              ? resolveSpecialEntry(rec.special, orderedArc, watchState, dataset)
              : null;

          const entryEpisode = rec.entryEpisode ?? resolution?.entryEpisode ?? orderedArc[0];
          const resumeEpisode = rec.resumeEpisode ?? resolution?.resumeEpisode;
          const resumeOrdinal = resolution?.resumeOrdinal ?? null;
          const hasStartedSpecial = Boolean(
            resolution ? resolution.hasStarted : resumeEpisode !== undefined
          );

          const castMembers =
            isMultiSpecial && rec.special
              ? getSpecialCastMembers(rec.special, dataset)
              : entryEpisode?.cast_members ?? [];

          const watchedInSpecial =
            selection.excludeWatched && rec.special
              ? orderedArc
                  .filter((ep) => watchedEpisodeIdSet.has(ep.episode_id))
                  .map((ep) => ep.episode_id)
              : [];

          const isStandaloneInProgress =
            !isMultiSpecial &&
            entryEpisode &&
            getEpisodeWatchStatus(watchState, entryEpisode.episode_id) === 'in_progress';

          const specialPlaylist =
            isMultiSpecial && rec.special?.playlist_id
              ? getPlaylistById(rec.special.playlist_id, dataset)
              : undefined;
          const isReverseOrder = Boolean(specialPlaylist?.is_reverse_order);

          // Cold-start multi-part special ALWAYS launches from Part 1 (entryEpisode)
          const part1Plan =
            isMultiSpecial && rec.special
              ? buildSpecialLinkPlan(rec.special, orderedArc, {
                  startFromEpisodeId: entryEpisode?.episode_id,
                  urlMode,
                  isReverseOrder,
                })
              : buildEpisodeLinkPlan(entryEpisode, { urlMode });

          const resumePlan =
            isMultiSpecial && rec.special && hasStartedSpecial
              ? buildSpecialLinkPlan(rec.special, orderedArc, {
                  startFromEpisodeId: resumeEpisode?.episode_id ?? entryEpisode?.episode_id,
                  excludeWatchedIds:
                    watchedInSpecial.length > 0 ? new Set(watchedInSpecial) : undefined,
                  skipPartKeys:
                    selection.excludeWatched && watchedPartKeySet.size > 0
                      ? watchedPartKeySet
                      : undefined,
                  urlMode,
                  isReverseOrder,
                })
              : !isMultiSpecial && isStandaloneInProgress && entryEpisode
                ? buildEpisodeLinkPlan(entryEpisode, {
                    startPartIndex: selection.excludeWatched
                      ? getNextUnwatchedPartIndex(watchState, entryEpisode)
                      : undefined,
                    urlMode,
                  })
                : null;

          const primaryPlan = resumePlan ?? part1Plan;
          const primaryThumb = entryEpisode ? getEpisodeThumbnailUrls(entryEpisode) : null;
          const detailTargetEp =
            hasStartedSpecial && resumeEpisode ? resumeEpisode : entryEpisode;

          return (
            <article
              key={`${rec.kind}-${rec.id}`}
              data-testid={`taste-rec-card-${idx + 1}`}
              className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
            >
              {isMultiSpecial && rec.special ? (
                <SpecialThumbnailCollage
                  special={rec.special}
                  episodes={orderedArc}
                  testId={`taste-rec-thumb-${idx + 1}`}
                />
              ) : entryEpisode ? (
                <button
                  type="button"
                  onClick={() => onOpenDetail(entryEpisode)}
                  className="w-full block rounded-lg overflow-hidden border border-white/10"
                  aria-label={`${rec.title_ko} 상세 보기`}
                >
                  <ThumbnailImage
                    thumbnailUrl={primaryThumb?.thumbnailUrl}
                    hqThumbnailUrl={primaryThumb?.hqThumbnailUrl}
                    alt={`${rec.title_ko} 썸네일`}
                    badge={`통산 ${entryEpisode.global_number}화`}
                    placeholderTitle={rec.title_ko}
                    placeholderSubtitle={entryEpisode.air_date}
                    formatId={entryEpisode.ontology.format[0]}
                    eraId={entryEpisode.era_id}
                    testId={`taste-rec-thumb-${idx + 1}`}
                  />
                </button>
              ) : null}

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span
                      className={`text-[11px] font-black px-2 py-0.5 rounded tabular-nums ${
                        idx === 0
                          ? 'bg-[#F5C518] text-[#141414]'
                          : 'bg-[#E50914] text-white'
                      }`}
                    >
                      {idx + 1}순위 추천
                    </span>
                    <span className="text-[11px] font-semibold text-[#B3B3B3]">
                      {isMultiSpecial
                        ? `특집 · ${orderedArc.length}화 연작 (1화부터)`
                        : '단독 에피소드'}
                    </span>
                    <AvailabilityBadge status={rec.availability_status} />
                  </div>
                  <h3 className="text-[16px] font-extrabold text-white leading-snug break-keep">
                    {rec.title_ko}
                  </h3>
                </div>
              </div>

              <p className="text-[13px] text-[#B3B3B3] leading-relaxed line-clamp-2">
                {rec.summary_ko}
              </p>

              {/* FULL Cast Display (zero truncation) */}
              {castMembers.length > 0 && (
                <p
                  data-testid={`taste-rec-cast-${idx + 1}`}
                  className="text-[11.5px] text-[#B3B3B3] leading-relaxed break-keep"
                >
                  <span className="font-bold text-white">출연 · </span>
                  {castMembers.join(' · ')}
                </p>
              )}

              {/* Why Today This Episode */}
              <div className="rounded-xl bg-[#141414] border border-white/10 p-3 space-y-1.5">
                <p className="text-[12px] font-bold text-[#F5C518]">왜 오늘 이 화인가</p>
                <p className="text-[12px] font-semibold text-white">{rec.reason_summary}</p>
                <ul className="space-y-0.5 text-[11px] text-[#B3B3B3]">
                  {rec.reasons.slice(0, 3).map((reason, rIdx) => (
                    <li key={rIdx}>• {reason}</li>
                  ))}
                </ul>
                {rec.matched_tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {rec.matched_tags.map((tagId) => (
                      <span
                        key={tagId}
                        className="text-[11px] px-2 py-0.5 rounded bg-[#232323] border border-white/10 text-white font-medium"
                      >
                        #{tagLabelMap.get(tagId) ?? tagId}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-2">
                  {primaryPlan.isAvailable && primaryPlan.primaryUrl ? (
                    primaryPlan.batches.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => onOpenQueueSheet(primaryPlan, rec.title_ko)}
                        data-testid={`taste-rec-launch-${idx + 1}`}
                        className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                      >
                        <ListVideo className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {isMultiSpecial && hasStartedSpecial && resumeOrdinal
                            ? `이어보기 (${resumeOrdinal}화부터 · ${primaryPlan.totalVideos}편)`
                            : isMultiSpecial
                              ? `1화부터 배치 큐 열기 (${primaryPlan.totalVideos}편)`
                              : `배치 큐 열기 (${primaryPlan.totalVideos}편)`}
                        </span>
                      </button>
                    ) : (
                      <a
                        href={primaryPlan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`taste-rec-launch-${idx + 1}`}
                        className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span className="truncate">
                          {isMultiSpecial && hasStartedSpecial && resumeOrdinal
                            ? `이어보기 (${resumeOrdinal}화부터)`
                            : isMultiSpecial
                              ? '1화부터 YouTube 바로 재생'
                              : 'YouTube 바로 재생'}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                      </a>
                    )
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#232323] text-[#8E8E8E] text-[12px] font-semibold truncate"
                    >
                      YouTube 원본 미등록
                    </button>
                  )}

                  {detailTargetEp && (
                    <button
                      type="button"
                      onClick={() => onOpenDetail(detailTargetEp)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-bold text-white shrink-0 transition"
                    >
                      상세
                    </button>
                  )}
                </div>

                {/* Explicit secondary Part 1 restart action when multi-part special is partially watched */}
                {isMultiSpecial && hasStartedSpecial && part1Plan.isAvailable && part1Plan.primaryUrl && (
                  part1Plan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onOpenQueueSheet(part1Plan, `${rec.title_ko} · 1화부터`)}
                      data-testid={`taste-rec-restart-${idx + 1}`}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5C518]/15 border border-[#F5C518]/45 text-[#F5C518] text-[12px] font-bold flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>1화부터 다시 보기 (배치 큐)</span>
                    </button>
                  ) : (
                    <a
                      href={part1Plan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`taste-rec-restart-${idx + 1}`}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5C518]/15 border border-[#F5C518]/45 text-[#F5C518] text-[12px] font-bold flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>1화부터 다시 보기</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-70 shrink-0" />
                    </a>
                  )
                )}
              </div>
            </article>
          );
        })}

        {recommendations.length === 0 && (
          <div className="bg-[#181818] rounded-2xl border border-white/10 p-6 text-center space-y-3">
            <p className="text-[13px] font-semibold text-white">
              선택한 필터 조건에 해당하는 추천 회차가 없습니다.
            </p>
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => ({
                  ...prev,
                  excludeWatched: false,
                  onlyOriginalFull: false,
                }))
              }
              className="min-h-[44px] px-4 rounded-xl bg-[#E50914] text-white text-[13px] font-bold"
            >
              필터 완화해서 다시 추천받기
            </button>
          </div>
        )}
      </div>
    );
  }

  // 5-Step Question Card Flow
  return (
    <div className="space-y-4 max-w-[720px] mx-auto" data-testid="taste-picker-view">
      {/* Progress Header */}
      <div className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-bold text-[#F5C518] tabular-nums">
            취향 고르기 · {stepIndex + 1} / {questions.length}단계
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[44px] px-3 text-[12px] font-semibold text-[#B3B3B3] hover:text-white"
          >
            처음부터
          </button>
        </div>

        {/* Step Progress Bars */}
        <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
          {questions.map((q, idx) => (
            <div
              key={q.question_id}
              className={`h-1.5 rounded-full transition-colors ${
                idx < stepIndex
                  ? 'bg-[#E50914]'
                  : idx === stepIndex
                    ? 'bg-[#F5C518]'
                    : 'bg-[#2E2E2E]'
              }`}
            />
          ))}
        </div>

        <div>
          <h2
            data-testid="taste-question-prompt"
            className="text-[18px] font-extrabold text-white leading-snug break-keep"
          >
            {currentQuestion?.prompt_ko}
          </h2>
          <p className="text-[12px] text-[#B3B3B3] mt-1">
            {isFilterStep
              ? '원하는 조건을 켜고 끄신 뒤 추천 결과를 확인하세요.'
              : '가장 끌리는 선택지 하나를 고르면 다음 질문으로 넘어갑니다.'}
          </p>
        </div>
      </div>

      {/* Multi-Choice Cards */}
      {currentQuestion && (
        <div className="space-y-2.5">
          {currentQuestion.options.map((opt) => {
            let isSelected = false;
            if (isFilterStep) {
              isSelected =
                opt.option_id === 'exclude_watched'
                  ? selection.excludeWatched
                  : opt.option_id === 'original_full_only'
                    ? selection.onlyOriginalFull
                    : false;
            } else {
              isSelected = (selection.answers[currentQuestion.question_id] ?? []).includes(
                opt.option_id
              );
            }

            return (
              <button
                key={opt.option_id}
                type="button"
                onClick={() => handleSelectOption(currentQuestion, opt.option_id)}
                data-testid={`taste-option-${opt.option_id}`}
                aria-pressed={isSelected}
                className={`w-full min-h-[64px] p-4 rounded-2xl border text-left transition-colors flex items-center justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#E50914]/15 border-[#E50914]'
                    : 'bg-[#181818] border-white/10 hover:border-white/30'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-white leading-snug">
                    {opt.label_ko}
                  </p>
                  <p className="text-[12px] text-[#B3B3B3] mt-0.5 leading-relaxed">
                    {opt.hint_ko}
                  </p>
                </div>

                <div
                  className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#232323] border-white/20 text-transparent'
                  }`}
                >
                  <Check className="w-4 h-4" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Navigation Controls */}
      <div className="flex items-center gap-2 pt-1">
        {stepIndex > 0 && (
          <button
            type="button"
            onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
            data-testid="taste-prev-btn"
            className="min-h-[44px] px-4 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[13px] font-semibold text-white flex items-center gap-1 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>이전</span>
          </button>
        )}

        {isFilterStep || currentQuestion?.multi_select ? (
          <button
            type="button"
            onClick={() => {
              if (stepIndex < questions.length - 1) {
                setStepIndex((prev) => prev + 1);
              } else {
                setShowResults(true);
              }
            }}
            data-testid="taste-submit-btn"
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#E50914] hover:bg-[#F6121D] text-white text-[14px] font-black flex items-center justify-center gap-1.5 transition"
          >
            <Sparkles className="w-4 h-4 text-[#F5C518]" />
            <span>오늘의 무도 추천 보기</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (stepIndex < questions.length - 1) {
                setStepIndex((prev) => prev + 1);
              } else {
                setShowResults(true);
              }
            }}
            data-testid="taste-skip-btn"
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#232323] border border-white/15 text-[13px] font-semibold text-[#B3B3B3] hover:text-white"
          >
            이 단계 건너뛰기
          </button>
        )}
      </div>
    </div>
  );
}
