import type {
  Episode,
  EpisodeWatchRecord,
  Era,
  Special,
  WatchState,
  WatchStatus,
} from '../types/archive';
import { getSortedOriginalParts } from './youtubeLinker';

export const WATCH_STORAGE_KEY = 'mudo_archive_watch_v1';

export interface EraCompletionStat {
  eraId: string;
  nameKo: string;
  shortLabel: string;
  totalCount: number;
  watchedCount: number;
  inProgressCount: number;
  unwatchedCount: number;
  completionRate: number;
}

export interface OverallCompletionStat {
  totalCount: number;
  watchedCount: number;
  inProgressCount: number;
  unwatchedCount: number;
  bookmarkedCount: number;
  completionRate: number;
}

export interface SpecialCompletionStat {
  specialId: string;
  titleKo: string;
  totalCount: number;
  watchedCount: number;
  inProgressCount: number;
  unwatchedCount: number;
  completionRate: number;
  hasStarted: boolean;
  isCompleted: boolean;
}

export interface YearCompletionStat {
  year: number;
  totalCount: number;
  watchedCount: number;
  inProgressCount: number;
  unwatchedCount: number;
  completionRate: number;
}

export function createEmptyWatchState(): WatchState {
  return {
    version: 1,
    episodes: {},
    bookmarked: [],
    updatedAt: null,
  };
}

function getDefaultStorage(): Storage | undefined {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    return (globalThis as { localStorage?: Storage }).localStorage;
  }
  return undefined;
}

function cloneWatchState(state: WatchState): WatchState {
  const episodes: Record<string, EpisodeWatchRecord> = {};
  for (const [epId, record] of Object.entries(state.episodes)) {
    episodes[epId] = {
      status: record.status,
      partProgress: { ...record.partProgress },
      lastWatchedAt: record.lastWatchedAt,
    };
  }
  return {
    version: 1,
    episodes,
    bookmarked: [...state.bookmarked],
    updatedAt: state.updatedAt,
  };
}

function isValidStatus(value: unknown): value is WatchStatus {
  return value === 'watched' || value === 'in_progress' || value === 'unwatched';
}

export function validateAndNormalizeWatchState(raw: unknown): WatchState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('올바른 시청 기록 JSON 객체가 아닙니다.');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error('지원하지 않는 시청 기록 버전입니다 (version: 1 필요).');
  }

  if (!obj.episodes || typeof obj.episodes !== 'object' || Array.isArray(obj.episodes)) {
    throw new Error('시청 기록의 episodes 필드가 올바르지 않습니다.');
  }

  if (!Array.isArray(obj.bookmarked)) {
    throw new Error('시청 기록의 bookmarked 필드가 배열이 아닙니다.');
  }

  const episodes: Record<string, EpisodeWatchRecord> = {};
  for (const [epId, val] of Object.entries(obj.episodes as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error(`에피소드(${epId}) 시청 기록 형식이 올바르지 않습니다.`);
    }
    const rec = val as Record<string, unknown>;
    if (!isValidStatus(rec.status)) {
      throw new Error(`에피소드(${epId}) 상태값이 올바르지 않습니다.`);
    }

    const partProgress: Record<string, boolean> = {};
    if (rec.partProgress !== undefined) {
      if (!rec.partProgress || typeof rec.partProgress !== 'object' || Array.isArray(rec.partProgress)) {
        throw new Error(`에피소드(${epId}) 파트 진행률 형식이 올바르지 않습니다.`);
      }
      for (const [partKey, checked] of Object.entries(rec.partProgress as Record<string, unknown>)) {
        if (typeof checked !== 'boolean') {
          throw new Error(`에피소드(${epId}) 파트(${partKey}) 값이 boolean이 아닙니다.`);
        }
        if (checked) {
          partProgress[partKey] = true;
        }
      }
    }

    const lastWatchedAt =
      rec.lastWatchedAt === null || typeof rec.lastWatchedAt === 'string'
        ? rec.lastWatchedAt
        : null;

    if (rec.status !== 'unwatched' || Object.keys(partProgress).length > 0) {
      episodes[epId] = {
        status: rec.status,
        partProgress,
        lastWatchedAt,
      };
    }
  }

  const bookmarkedSeen = new Set<string>();
  const bookmarked: string[] = [];
  for (const item of obj.bookmarked) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new Error('찜 목록(bookmarked)에는 문자열 에피소드 ID만 포함될 수 있습니다.');
    }
    if (!bookmarkedSeen.has(item)) {
      bookmarkedSeen.add(item);
      bookmarked.push(item);
    }
  }

  const updatedAt =
    obj.updatedAt === null || typeof obj.updatedAt === 'string' ? obj.updatedAt : null;

  return {
    version: 1,
    episodes,
    bookmarked,
    updatedAt,
  };
}

export function loadWatchState(storage?: Storage): WatchState {
  const target = storage ?? getDefaultStorage();
  if (!target) return createEmptyWatchState();

  try {
    const raw = target.getItem(WATCH_STORAGE_KEY);
    if (!raw) return createEmptyWatchState();
    const parsed = JSON.parse(raw) as unknown;
    return validateAndNormalizeWatchState(parsed);
  } catch {
    return createEmptyWatchState();
  }
}

export function saveWatchState(state: WatchState, storage?: Storage): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;
  target.setItem(WATCH_STORAGE_KEY, JSON.stringify(state));
}

export function resetWatchState(storage?: Storage): WatchState {
  const empty = createEmptyWatchState();
  const target = storage ?? getDefaultStorage();
  if (target) {
    target.removeItem(WATCH_STORAGE_KEY);
  }
  return empty;
}

export function getEpisodeWatchRecord(
  state: WatchState,
  episodeId: string
): EpisodeWatchRecord | undefined {
  return state.episodes[episodeId];
}

export function getEpisodeWatchStatus(state: WatchState, episodeId: string): WatchStatus {
  return state.episodes[episodeId]?.status ?? 'unwatched';
}

export function isPartWatched(
  state: WatchState,
  episodeId: string,
  partIndex: number
): boolean {
  return Boolean(state.episodes[episodeId]?.partProgress[String(partIndex)]);
}

export function isEpisodeBookmarked(state: WatchState, episodeId: string): boolean {
  return state.bookmarked.includes(episodeId);
}

export function getBookmarkedEpisodeIds(state: WatchState): string[] {
  return [...state.bookmarked];
}

export function getUnwatchedEpisodeIds(state: WatchState, episodes: Episode[]): string[] {
  return episodes
    .filter((ep) => getEpisodeWatchStatus(state, ep.episode_id) === 'unwatched')
    .map((ep) => ep.episode_id);
}

export function getIncompleteEpisodeIds(state: WatchState, episodes: Episode[]): string[] {
  return episodes
    .filter((ep) => getEpisodeWatchStatus(state, ep.episode_id) !== 'watched')
    .map((ep) => ep.episode_id);
}

export function getWatchedEpisodeIdSet(state: WatchState): Set<string> {
  const set = new Set<string>();
  for (const [epId, record] of Object.entries(state.episodes)) {
    if (record.status === 'watched') {
      set.add(epId);
    }
  }
  return set;
}

export function getWatchedPartKeySet(state: WatchState): Set<string> {
  const keys = new Set<string>();
  for (const [epId, record] of Object.entries(state.episodes)) {
    for (const [partIdx, watched] of Object.entries(record.partProgress)) {
      if (watched) {
        keys.add(`${epId}:${partIdx}`);
      }
    }
  }
  return keys;
}

export function getNextUnwatchedPartIndex(
  state: WatchState,
  episode: Episode
): number | undefined {
  const parts = getSortedOriginalParts(episode);
  if (parts.length === 0) return undefined;
  const next = parts.find((p) => !isPartWatched(state, episode.episode_id, p.part_index));
  return next?.part_index ?? parts[0].part_index;
}

export function togglePartWatched(
  state: WatchState,
  episode: Episode,
  partIndex: number,
  explicitWatched?: boolean,
  nowIso = new Date().toISOString()
): WatchState {
  const next = cloneWatchState(state);
  const currentRecord = next.episodes[episode.episode_id];
  const partKey = String(partIndex);
  const currentChecked = Boolean(currentRecord?.partProgress[partKey]);
  const targetChecked = explicitWatched ?? !currentChecked;

  const partProgress: Record<string, boolean> = { ...(currentRecord?.partProgress ?? {}) };
  if (targetChecked) {
    partProgress[partKey] = true;
  } else {
    delete partProgress[partKey];
  }

  const knownPartKeys = [...new Set(getSortedOriginalParts(episode).map((p) => String(p.part_index)))];
  let status: WatchStatus;

  if (knownPartKeys.length > 0) {
    const checkedKnownCount = knownPartKeys.filter((k) => Boolean(partProgress[k])).length;
    if (checkedKnownCount >= knownPartKeys.length) {
      status = 'watched';
    } else if (checkedKnownCount > 0 || Object.keys(partProgress).length > 0) {
      status = 'in_progress';
    } else {
      status = 'unwatched';
    }
  } else {
    status = Object.keys(partProgress).length > 0 ? 'in_progress' : 'unwatched';
  }

  if (status === 'unwatched') {
    delete next.episodes[episode.episode_id];
  } else {
    next.episodes[episode.episode_id] = {
      status,
      partProgress,
      lastWatchedAt: targetChecked ? nowIso : (currentRecord?.lastWatchedAt ?? nowIso),
    };
  }

  next.updatedAt = nowIso;
  return next;
}

export function toggleEpisodeWatched(
  state: WatchState,
  episode: Episode,
  explicitWatched?: boolean,
  nowIso = new Date().toISOString()
): WatchState {
  const next = cloneWatchState(state);
  const currentStatus = getEpisodeWatchStatus(next, episode.episode_id);
  const targetWatched = explicitWatched ?? currentStatus !== 'watched';

  if (targetWatched) {
    const partProgress: Record<string, boolean> = {};
    for (const part of getSortedOriginalParts(episode)) {
      partProgress[String(part.part_index)] = true;
    }
    next.episodes[episode.episode_id] = {
      status: 'watched',
      partProgress,
      lastWatchedAt: nowIso,
    };
  } else {
    delete next.episodes[episode.episode_id];
  }

  next.updatedAt = nowIso;
  return next;
}

export function toggleBookmark(
  state: WatchState,
  episodeId: string,
  explicitBookmarked?: boolean,
  nowIso = new Date().toISOString()
): WatchState {
  const next = cloneWatchState(state);
  const currentlyBookmarked = next.bookmarked.includes(episodeId);
  const shouldBookmark = explicitBookmarked ?? !currentlyBookmarked;

  if (shouldBookmark && !currentlyBookmarked) {
    next.bookmarked.unshift(episodeId);
  } else if (!shouldBookmark && currentlyBookmarked) {
    next.bookmarked = next.bookmarked.filter((id) => id !== episodeId);
  }

  next.updatedAt = nowIso;
  return next;
}

export function getContinueWatching(
  state: WatchState,
  episodes: Episode[],
  limit = 10
): Episode[] {
  const inProgress: Array<{ ep: Episode; ts: string }> = [];
  for (const ep of episodes) {
    const rec = state.episodes[ep.episode_id];
    if (rec?.status === 'in_progress') {
      inProgress.push({
        ep,
        ts: rec.lastWatchedAt ?? '',
      });
    }
  }

  inProgress.sort((a, b) => {
    if (a.ts !== b.ts) {
      return b.ts.localeCompare(a.ts);
    }
    return a.ep.global_number - b.ep.global_number;
  });

  return inProgress.slice(0, limit).map((entry) => entry.ep);
}

export function getEraCompletionStats(
  state: WatchState,
  eras: Era[],
  episodes: Episode[]
): EraCompletionStat[] {
  const byEra = new Map<string, Episode[]>();
  for (const ep of episodes) {
    const list = byEra.get(ep.era_id);
    if (list) {
      list.push(ep);
    } else {
      byEra.set(ep.era_id, [ep]);
    }
  }

  return eras.map((era) => {
    const eraEpisodes = byEra.get(era.era_id) ?? [];
    const totalCount = eraEpisodes.length;
    let watchedCount = 0;
    let inProgressCount = 0;

    for (const ep of eraEpisodes) {
      const status = getEpisodeWatchStatus(state, ep.episode_id);
      if (status === 'watched') watchedCount += 1;
      else if (status === 'in_progress') inProgressCount += 1;
    }

    const unwatchedCount = Math.max(0, totalCount - watchedCount - inProgressCount);
    const completionRate = totalCount > 0 ? watchedCount / totalCount : 0;

    return {
      eraId: era.era_id,
      nameKo: era.name_ko,
      shortLabel: era.short_label,
      totalCount,
      watchedCount,
      inProgressCount,
      unwatchedCount,
      completionRate,
    };
  });
}

export function getOverallCompletionStats(
  state: WatchState,
  episodes: Episode[]
): OverallCompletionStat {
  const totalCount = episodes.length;
  let watchedCount = 0;
  let inProgressCount = 0;

  for (const ep of episodes) {
    const status = getEpisodeWatchStatus(state, ep.episode_id);
    if (status === 'watched') watchedCount += 1;
    else if (status === 'in_progress') inProgressCount += 1;
  }

  const unwatchedCount = Math.max(0, totalCount - watchedCount - inProgressCount);
  const completionRate = totalCount > 0 ? watchedCount / totalCount : 0;

  return {
    totalCount,
    watchedCount,
    inProgressCount,
    unwatchedCount,
    bookmarkedCount: state.bookmarked.length,
    completionRate,
  };
}

export function getSpecialCompletionStat(
  state: WatchState,
  special: Special,
  specialEpisodes?: Episode[]
): SpecialCompletionStat {
  const episodeIds =
    specialEpisodes && specialEpisodes.length > 0
      ? specialEpisodes.map((ep) => ep.episode_id)
      : special.episode_ids;
  const uniqueIds = [...new Set(episodeIds)];
  const totalCount = uniqueIds.length;
  let watchedCount = 0;
  let inProgressCount = 0;

  for (const epId of uniqueIds) {
    const status = getEpisodeWatchStatus(state, epId);
    if (status === 'watched') watchedCount += 1;
    else if (status === 'in_progress') inProgressCount += 1;
  }

  const unwatchedCount = Math.max(0, totalCount - watchedCount - inProgressCount);
  const completionRate = totalCount > 0 ? watchedCount / totalCount : 0;

  return {
    specialId: special.special_id,
    titleKo: special.title_ko,
    totalCount,
    watchedCount,
    inProgressCount,
    unwatchedCount,
    completionRate,
    hasStarted: watchedCount > 0 || inProgressCount > 0,
    isCompleted: totalCount > 0 && watchedCount === totalCount,
  };
}

export function getSpecialCompletionStats(
  state: WatchState,
  specials: Special[],
  episodes: Episode[]
): SpecialCompletionStat[] {
  const epById = new Map<string, Episode>();
  for (const ep of episodes) {
    epById.set(ep.episode_id, ep);
  }
  return specials.map((sp) => {
    const spEps = sp.episode_ids
      .map((id) => epById.get(id))
      .filter((ep): ep is Episode => Boolean(ep));
    return getSpecialCompletionStat(state, sp, spEps);
  });
}

export function getYearCompletionStats(
  state: WatchState,
  episodes: Episode[]
): YearCompletionStat[] {
  const byYear = new Map<number, Episode[]>();
  for (const ep of episodes) {
    const year = Number(ep.air_date.slice(0, 4));
    if (!Number.isFinite(year) || year <= 0) continue;
    const list = byYear.get(year);
    if (list) {
      list.push(ep);
    } else {
      byYear.set(year, [ep]);
    }
  }

  const years = [...byYear.keys()].sort((a, b) => a - b);
  return years.map((year) => {
    const yearEps = byYear.get(year) ?? [];
    const totalCount = yearEps.length;
    let watchedCount = 0;
    let inProgressCount = 0;

    for (const ep of yearEps) {
      const status = getEpisodeWatchStatus(state, ep.episode_id);
      if (status === 'watched') watchedCount += 1;
      else if (status === 'in_progress') inProgressCount += 1;
    }

    const unwatchedCount = Math.max(0, totalCount - watchedCount - inProgressCount);
    const completionRate = totalCount > 0 ? watchedCount / totalCount : 0;

    return {
      year,
      totalCount,
      watchedCount,
      inProgressCount,
      unwatchedCount,
      completionRate,
    };
  });
}

export function exportWatchStateJson(state: WatchState): string {
  return JSON.stringify(state, null, 2);
}

export function importWatchStateJson(jsonStr: string): WatchState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error('JSON 형식이 올바르지 않습니다. 백업 파일 내용을 확인해 주세요.');
  }
  return validateAndNormalizeWatchState(parsed);
}
