import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  EpisodeOntology,
  OntologyAxisItem,
  OntologyConfig,
  Special,
  TasteOption,
  TasteRecommendation,
  TasteSelection,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getEpisodesForSpecial } from './dataLoader';
import { buildOrderedSpecialArc, resolveSpecialEntry } from './seriesEntry';
import { getEpisodeWatchStatus, getWatchedPartKeySet } from './watchStore';
import { buildEpisodeQueuePlan } from './youtubeLinker';

const AVAILABILITY_PRIORITY: Record<AvailabilityStatus, number> = {
  full_available: 4,
  segmented_only: 3,
  partial_available: 2,
  unavailable_on_youtube: 0,
};

const AVAILABILITY_SCORE_BONUS: Record<AvailabilityStatus, number> = {
  full_available: 0.6,
  segmented_only: 0.4,
  partial_available: 0.2,
  unavailable_on_youtube: -5.0,
};

const AVAILABILITY_REASON_LABEL: Record<AvailabilityStatus, string> = {
  full_available: '공식 YouTube 원본 완편 재생 가능',
  segmented_only: '공식 회차 분할 재생목록 지원',
  partial_available: '공식 YouTube 일부 파트 시청 가능',
  unavailable_on_youtube: 'YouTube 원본 미등록 (메타 아카이브)',
};

export interface TasteEngineOptions {
  limit?: number;
  includeSpecials?: boolean;
  includeStandaloneEpisodes?: boolean;
}

export function isOriginalFullStatus(status: AvailabilityStatus): boolean {
  return status === 'full_available' || status === 'segmented_only';
}

function buildTagLabelLookup(ontology: OntologyConfig): Map<string, OntologyAxisItem> {
  const map = new Map<string, OntologyAxisItem>();
  const allGroups = [
    ontology.axes.format,
    ontology.axes.themes,
    ontology.axes.members_focus,
    ontology.axes.mood,
    ontology.axes.viewing_context,
    ontology.axes.intensity,
  ];
  for (const group of allGroups) {
    for (const item of group) {
      map.set(item.id, item);
    }
  }
  return map;
}

function extractOntologyTagSet(ontology: EpisodeOntology): Set<string> {
  const tags = new Set<string>();
  for (const t of ontology.format) tags.add(t);
  for (const t of ontology.themes) tags.add(t);
  for (const t of ontology.members_focus) tags.add(t);
  for (const t of ontology.mood) tags.add(t);
  for (const t of ontology.viewing_context) tags.add(t);
  if (ontology.intensity) tags.add(ontology.intensity);
  return tags;
}

function collectSelectedOptions(
  ontology: OntologyConfig,
  selection: TasteSelection
): TasteOption[] {
  const selected: TasteOption[] = [];
  for (const question of ontology.taste_questions) {
    const chosenIds = selection.answers[question.question_id] ?? [];
    if (chosenIds.length === 0) continue;
    const chosenSet = new Set(chosenIds);
    for (const opt of question.options) {
      if (chosenSet.has(opt.option_id)) {
        selected.push(opt);
      }
    }
  }
  return selected;
}

interface CandidateItem {
  kind: 'special' | 'episode';
  id: string;
  title_ko: string;
  summary_ko: string;
  era_id: string;
  ontology: EpisodeOntology;
  availability_status: AvailabilityStatus;
  firstGlobalNumber: number;
  special?: Special;
  episodes: Episode[];
  specialEpisodes?: Episode[];
  entryEpisode?: Episode;
  resumeEpisode?: Episode;
}

function scoreCandidate(
  candidate: CandidateItem,
  selectedOptions: TasteOption[],
  tagLookup: Map<string, OntologyAxisItem>,
  eraNameById: Map<string, string>
): TasteRecommendation {
  const candidateTags = extractOntologyTagSet(candidate.ontology);
  let score = AVAILABILITY_SCORE_BONUS[candidate.availability_status];

  const tagContribution = new Map<string, number>();
  const matchedOptionLabels: string[] = [];
  let eraMatched = false;

  for (const opt of selectedOptions) {
    let optContributed = false;

    for (const [tagId, weight] of Object.entries(opt.tag_weights)) {
      if (candidateTags.has(tagId)) {
        score += weight;
        tagContribution.set(tagId, (tagContribution.get(tagId) ?? 0) + weight);
        optContributed = true;
      }
    }

    const allErasCovered =
      eraNameById.size > 0 &&
      Boolean(opt.era_ids && opt.era_ids.length >= eraNameById.size) &&
      [...eraNameById.keys()].every((id) => opt.era_ids!.includes(id));

    if (
      opt.option_id !== 'any_era' &&
      !allErasCovered &&
      opt.era_ids &&
      opt.era_ids.length > 0 &&
      opt.era_ids.includes(candidate.era_id)
    ) {
      score += 3.0;
      eraMatched = true;
      optContributed = true;
    }

    if (optContributed && !matchedOptionLabels.includes(opt.label_ko)) {
      matchedOptionLabels.push(opt.label_ko);
    }
  }

  const sortedMatchedTags = [...tagContribution.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })
    .map(([tagId]) => tagId);

  const matchedTagLabels = sortedMatchedTags
    .slice(0, 3)
    .map((id) => tagLookup.get(id)?.label_ko ?? id);

  const reasons: string[] = [];
  if (matchedOptionLabels.length > 0) {
    reasons.push(`선택한 취향(${matchedOptionLabels.slice(0, 2).join(' · ')})과 직접 맞닿아 있습니다.`);
  }
  if (matchedTagLabels.length > 0) {
    reasons.push(`핵심 온톨로지 태그: ${matchedTagLabels.join(', ')}`);
  }
  if (eraMatched) {
    const eraName = eraNameById.get(candidate.era_id);
    if (eraName) {
      reasons.push(`원하는 시대 감성(${eraName})에 속하는 회차입니다.`);
    }
  }
  if (candidate.kind === 'special' && candidate.episodes.length > 1) {
    reasons.push(`총 ${candidate.episodes.length}화 구성 · ${AVAILABILITY_REASON_LABEL[candidate.availability_status]}`);
  } else {
    reasons.push(AVAILABILITY_REASON_LABEL[candidate.availability_status]);
  }

  const reasonSummary =
    matchedTagLabels.length > 0
      ? `${matchedTagLabels.join('·')} 성향이 뚜렷해 오늘 분위기에 잘 어울립니다.`
      : `${eraNameById.get(candidate.era_id) ?? '무한도전'} 대표 에피소드로 바로 보기 좋습니다.`;

  return {
    kind: candidate.kind,
    id: candidate.id,
    title_ko: candidate.title_ko,
    summary_ko: candidate.summary_ko,
    score: Number(score.toFixed(3)),
    availability_status: candidate.availability_status,
    reasons,
    reason_summary: reasonSummary,
    matched_tags: sortedMatchedTags,
    special: candidate.special,
    episodes: candidate.episodes,
    specialEpisodes: candidate.specialEpisodes,
    entryEpisode: candidate.entryEpisode,
    resumeEpisode: candidate.resumeEpisode,
  };
}

export function recommendByTaste(
  dataset: ArchiveDataset,
  selection: TasteSelection,
  watchState: WatchState,
  options: TasteEngineOptions = {}
): TasteRecommendation[] {
  const limit = options.limit ?? 5;
  const includeSpecials = options.includeSpecials ?? true;
  const includeStandaloneEpisodes = options.includeStandaloneEpisodes ?? true;

  const selectedOptions = collectSelectedOptions(dataset.ontology, selection);
  const tagLookup = buildTagLabelLookup(dataset.ontology);
  const eraNameById = new Map(dataset.eras.map((e) => [e.era_id, e.short_label || e.name_ko]));

  const candidates: CandidateItem[] = [];
  const coveredEpisodeIds = new Set<string>();

  if (includeSpecials) {
    for (const special of dataset.specials) {
      const specialEpisodes = getEpisodesForSpecial(special.special_id, dataset);
      if (specialEpisodes.length === 0) continue;

      const orderedArc = buildOrderedSpecialArc(special, specialEpisodes, dataset);

      // Only multi-episode specials belong in the specials branch;
      // single-episode specials (episode_count === 1 without co-aired entry) are handled by the standalone episode branch.
      if (special.episode_count <= 1 && orderedArc.length <= 1) {
        continue;
      }

      const resolution = resolveSpecialEntry(special, specialEpisodes, watchState, dataset);
      const entryEpisode = resolution.entryEpisode;
      if (!entryEpisode) continue;

      if (
        selection.onlyOriginalFull &&
        (!isOriginalFullStatus(special.availability_status) ||
          !isOriginalFullStatus(entryEpisode.youtube.availability_status))
      ) {
        continue;
      }

      const activeEpisodes = selection.excludeWatched
        ? resolution.orderedArc.filter(
            (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) !== 'watched'
          )
        : resolution.orderedArc;

      if (activeEpisodes.length === 0) {
        continue;
      }

      // Only cover episodes natively owned by this special (not a co-aired entry episode owned by a preceding special)
      for (const ep of specialEpisodes) {
        coveredEpisodeIds.add(ep.episode_id);
      }

      candidates.push({
        kind: 'special',
        id: special.special_id,
        title_ko: special.title_ko,
        summary_ko: special.summary_ko,
        era_id: special.era_id,
        ontology: special.ontology,
        availability_status: special.availability_status,
        firstGlobalNumber: entryEpisode.global_number,
        special,
        episodes: activeEpisodes,
        specialEpisodes: resolution.orderedArc,
        entryEpisode,
        resumeEpisode: resolution.resumeEpisode,
      });
    }
  }

  if (includeStandaloneEpisodes) {
    for (const ep of dataset.episodes) {
      if (includeSpecials && coveredEpisodeIds.has(ep.episode_id)) {
        continue;
      }
      if (selection.onlyOriginalFull && !isOriginalFullStatus(ep.youtube.availability_status)) {
        continue;
      }
      const epStatus = getEpisodeWatchStatus(watchState, ep.episode_id);
      if (selection.excludeWatched && epStatus === 'watched') {
        continue;
      }

      candidates.push({
        kind: 'episode',
        id: ep.episode_id,
        title_ko: ep.title_ko,
        summary_ko: ep.synopsis_ko,
        era_id: ep.era_id,
        ontology: ep.ontology,
        availability_status: ep.youtube.availability_status,
        firstGlobalNumber: ep.global_number,
        episodes: [ep],
        entryEpisode: ep,
        resumeEpisode: epStatus === 'in_progress' ? ep : undefined,
      });
    }
  }

  const scored = candidates.map((cand) => ({
    rec: scoreCandidate(cand, selectedOptions, tagLookup, eraNameById),
    firstGlobalNumber: cand.firstGlobalNumber,
  }));

  scored.sort((a, b) => {
    if (b.rec.score !== a.rec.score) {
      return b.rec.score - a.rec.score;
    }
    const availDiff =
      AVAILABILITY_PRIORITY[b.rec.availability_status] -
      AVAILABILITY_PRIORITY[a.rec.availability_status];
    if (availDiff !== 0) {
      return availDiff;
    }
    if (a.firstGlobalNumber !== b.firstGlobalNumber) {
      return a.firstGlobalNumber - b.firstGlobalNumber;
    }
    return a.rec.id.localeCompare(b.rec.id);
  });

  return scored.slice(0, limit).map((entry) => entry.rec);
}

export function buildTasteRecommendationQueue(
  recommendations: TasteRecommendation[],
  watchState: WatchState,
  options: { excludeWatched?: boolean; urlMode?: YouTubeUrlMode } = {}
): YouTubeLinkPlan {
  const excludeWatched = options.excludeWatched ?? true;
  const orderedEpisodes: Episode[] = [];
  const seenIds = new Set<string>();

  for (const rec of recommendations) {
    for (const ep of rec.episodes) {
      if (seenIds.has(ep.episode_id)) continue;
      if (excludeWatched && getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched') {
        continue;
      }
      seenIds.add(ep.episode_id);
      orderedEpisodes.push(ep);
    }
  }

  const skipPartKeys = excludeWatched ? getWatchedPartKeySet(watchState) : undefined;
  return buildEpisodeQueuePlan(orderedEpisodes, {
    labelPrefix: '추천 큐',
    urlMode: options.urlMode ?? 'https',
    skipPartKeys,
  });
}
