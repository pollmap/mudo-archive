import { beforeEach, describe, expect, it } from 'vitest';
import type { Episode, Era, Special } from '../types/archive';
import {
  createEmptyWatchState,
  exportWatchStateJson,
  getBookmarkedEpisodeIds,
  getContinueWatching,
  getEpisodeWatchStatus,
  getEraCompletionStats,
  getNextUnwatchedPartIndex,
  getOverallCompletionStats,
  getSpecialCompletionStat,
  getSpecialCompletionStats,
  getUnwatchedEpisodeIds,
  getYearCompletionStats,
  importWatchStateJson,
  isEpisodeBookmarked,
  loadWatchState,
  resetWatchState,
  saveWatchState,
  toggleBookmark,
  toggleEpisodeWatched,
  togglePartWatched,
  WATCH_STORAGE_KEY,
} from '../lib/watchStore';

function makeEpisode(
  id: string,
  globalNumber: number,
  eraId: string,
  partCount: number
): Episode {
  const parts = Array.from({ length: partCount }, (_, idx) => ({
    video_id: `${id}_p${idx + 1}`,
    part_index: idx + 1,
    title: `${id} ${idx + 1}편`,
    channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
    channel_name: '올끌',
    duration_sec: 900,
    tier: 'original_full_part' as const,
    match_confidence: 0.99,
    match_reason: 'exact',
  }));

  return {
    episode_id: id,
    global_number: globalNumber,
    era_id: eraId,
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: globalNumber,
    air_date: '2009-01-01',
    title_ko: `테스트 에피소드 ${globalNumber}`,
    title_en: `Test Episode ${globalNumber}`,
    ko_source: 'curated_ko',
    special_id: null,
    synopsis_ko: '테스트 줄거리입니다.',
    synopsis_en: 'Test synopsis.',
    filming_locations: [],
    cast_members: ['유재석'],
    guests: [],
    runtime_min_est: 70,
    ontology: {
      format: ['chase'],
      themes: ['teamwork_crisis'],
      members_focus: ['group_all'],
      mood: ['high_tension'],
      viewing_context: ['meal_companion'],
      intensity: 'medium_engage',
    },
    relations: {
      prev_episode_id: null,
      next_episode_id: null,
      sequel_ids: [],
      related_special_ids: [],
    },
    youtube: {
      availability_status: partCount > 0 ? 'full_available' : 'unavailable_on_youtube',
      canonical_tier: partCount > 0 ? 'original_full_part' : 'unavailable',
      episode_playlist_id: null,
      special_playlist_id: null,
      parts,
      dedup_removed_count: 0,
    },
  };
}

describe('watchStore', () => {
  const eras: Era[] = [
    {
      era_id: 'era-1-reckless',
      name_ko: '무모한 도전 (1기)',
      short_label: '무모한 도전',
      start_date: '2005-04-23',
      end_date: '2005-10-22',
      episode_count: 2,
      summary_ko: '1기',
      core_cast: ['유재석'],
    },
    {
      era_id: 'era-4-golden-6',
      name_ko: '6~7인 황금기',
      short_label: '황금기',
      start_date: '2008-06-07',
      end_date: '2012-07-21',
      episode_count: 2,
      summary_ko: '황금기',
      core_cast: ['유재석', '박명수'],
    },
  ];

  const ep1 = makeEpisode('ic-s01-e001', 1, 'era-1-reckless', 3);
  const ep2 = makeEpisode('ic-s01-e002', 2, 'era-1-reckless', 2);
  const ep3 = makeEpisode('ic-s03-e150', 203, 'era-4-golden-6', 2);
  const ep4 = makeEpisode('ic-s03-e151', 204, 'era-4-golden-6', 0);
  const allEpisodes = [ep1, ep2, ep3, ep4];

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('rolls up part-level toggles into in_progress, watched, and unwatched statuses', () => {
    let state = createEmptyWatchState();
    expect(getEpisodeWatchStatus(state, ep1.episode_id)).toBe('unwatched');

    // Check 1 of 3 parts -> in_progress
    state = togglePartWatched(state, ep1, 1, undefined, '2026-12-26T08:00:00Z');
    expect(getEpisodeWatchStatus(state, ep1.episode_id)).toBe('in_progress');
    expect(getNextUnwatchedPartIndex(state, ep1)).toBe(2);

    // Check remaining parts -> watched
    state = togglePartWatched(state, ep1, 2, true, '2026-12-26T08:15:00Z');
    state = togglePartWatched(state, ep1, 3, true, '2026-12-26T08:30:00Z');
    expect(getEpisodeWatchStatus(state, ep1.episode_id)).toBe('watched');

    // Uncheck 1 part -> back to in_progress
    state = togglePartWatched(state, ep1, 2, false, '2026-12-26T08:35:00Z');
    expect(getEpisodeWatchStatus(state, ep1.episode_id)).toBe('in_progress');
    expect(getNextUnwatchedPartIndex(state, ep1)).toBe(2);

    // Uncheck remaining parts -> unwatched
    state = togglePartWatched(state, ep1, 1, false);
    state = togglePartWatched(state, ep1, 3, false);
    expect(getEpisodeWatchStatus(state, ep1.episode_id)).toBe('unwatched');
  });

  it('toggles whole episode watched state and manages bookmarks', () => {
    let state = createEmptyWatchState();
    state = toggleEpisodeWatched(state, ep2, true, '2026-12-26T09:00:00Z');
    expect(getEpisodeWatchStatus(state, ep2.episode_id)).toBe('watched');
    expect(state.episodes[ep2.episode_id].partProgress).toEqual({ '1': true, '2': true });

    state = toggleEpisodeWatched(state, ep2, false);
    expect(getEpisodeWatchStatus(state, ep2.episode_id)).toBe('unwatched');

    state = toggleBookmark(state, ep1.episode_id);
    state = toggleBookmark(state, ep3.episode_id);
    expect(isEpisodeBookmarked(state, ep1.episode_id)).toBe(true);
    expect(getBookmarkedEpisodeIds(state)).toEqual([ep3.episode_id, ep1.episode_id]);

    state = toggleBookmark(state, ep1.episode_id, false);
    expect(getBookmarkedEpisodeIds(state)).toEqual([ep3.episode_id]);
  });

  it('orders continue-watching by most recent timestamp and computes era stats', () => {
    let state = createEmptyWatchState();
    state = togglePartWatched(state, ep1, 1, true, '2026-12-26T07:00:00Z');
    state = togglePartWatched(state, ep3, 1, true, '2026-12-26T10:00:00Z');
    state = toggleEpisodeWatched(state, ep2, true, '2026-12-26T08:00:00Z');

    const continueList = getContinueWatching(state, allEpisodes);
    expect(continueList.map((e) => e.episode_id)).toEqual([ep3.episode_id, ep1.episode_id]);

    expect(getUnwatchedEpisodeIds(state, allEpisodes)).toEqual([ep4.episode_id]);

    const eraStats = getEraCompletionStats(state, eras, allEpisodes);
    expect(eraStats[0]).toMatchObject({
      eraId: 'era-1-reckless',
      totalCount: 2,
      watchedCount: 1,
      inProgressCount: 1,
      unwatchedCount: 0,
      completionRate: 0.5,
    });

    const overall = getOverallCompletionStats(state, allEpisodes);
    expect(overall).toMatchObject({
      totalCount: 4,
      watchedCount: 1,
      inProgressCount: 2,
      unwatchedCount: 1,
      completionRate: 0.25,
    });
  });

  it('persists to localStorage under mudo_archive_watch_v1 and recovers from corrupt JSON', () => {
    let state = createEmptyWatchState();
    state = toggleEpisodeWatched(state, ep1, true, '2026-12-26T11:00:00Z');
    state = toggleBookmark(state, ep3.episode_id, true);
    saveWatchState(state);

    const raw = window.localStorage.getItem(WATCH_STORAGE_KEY);
    expect(raw).not.toBeNull();

    const loaded = loadWatchState();
    expect(getEpisodeWatchStatus(loaded, ep1.episode_id)).toBe('watched');
    expect(getBookmarkedEpisodeIds(loaded)).toEqual([ep3.episode_id]);

    // Corrupt data should safely fall back to empty state
    window.localStorage.setItem(WATCH_STORAGE_KEY, '{not-valid-json');
    expect(loadWatchState()).toEqual(createEmptyWatchState());

    const reset = resetWatchState();
    expect(reset).toEqual(createEmptyWatchState());
    expect(window.localStorage.getItem(WATCH_STORAGE_KEY)).toBeNull();
  });

  it('validates JSON export and import strictly', () => {
    let state = createEmptyWatchState();
    state = togglePartWatched(state, ep1, 1, true, '2026-12-26T12:00:00Z');
    state = toggleBookmark(state, ep2.episode_id, true);

    const exported = exportWatchStateJson(state);
    const imported = importWatchStateJson(exported);
    expect(imported).toEqual(state);

    expect(() => importWatchStateJson('bad json')).toThrow();
    expect(() =>
      importWatchStateJson(JSON.stringify({ version: 2, episodes: {}, bookmarked: [] }))
    ).toThrow();
    expect(() =>
      importWatchStateJson(
        JSON.stringify({
          version: 1,
          episodes: { 'ic-s01-e001': { status: 'invalid_status', partProgress: {} } },
          bookmarked: [],
        })
      )
    ).toThrow();
  });

  it('counts only original playable parts when rolling up togglePartWatched status', () => {
    const mixedEp: Episode = {
      ...ep2,
      youtube: {
        ...ep2.youtube,
        parts: [
          ...ep2.youtube.parts,
          {
            video_id: 'edited_clip',
            part_index: 99,
            title: '오분순삭',
            channel_id: 'UC9idb-NIhZrI6wkPesc3MUg',
            channel_name: '오분순삭',
            duration_sec: 300,
            tier: 'edited_highlight',
            match_confidence: 0.9,
            match_reason: 'filtered',
          },
        ],
      },
    };

    let state = createEmptyWatchState();
    state = togglePartWatched(state, mixedEp, 1, true);
    expect(getEpisodeWatchStatus(state, mixedEp.episode_id)).toBe('in_progress');
    expect(getNextUnwatchedPartIndex(state, mixedEp)).toBe(2);

    state = togglePartWatched(state, mixedEp, 2, true);
    expect(getEpisodeWatchStatus(state, mixedEp.episode_id)).toBe('watched');
  });

  it('computes special and yearly completion stats accurately', () => {
    const ep2005 = { ...ep1, air_date: '2005-04-23', special_id: 'sp-s1' };
    const ep2005b = { ...ep2, air_date: '2005-04-30', special_id: 'sp-s1' };
    const ep2009 = { ...ep3, air_date: '2009-09-05', special_id: 'sp-s3' };
    const sp1: Special = {
      special_id: 'sp-s1',
      title_ko: '무모한 도전',
      summary_ko: '1기',
      era_id: 'era-1-reckless',
      episode_ids: [ep2005.episode_id, ep2005b.episode_id],
      episode_count: 2,
      start_date: '2005-04-23',
      end_date: '2005-04-30',
      ontology: ep2005.ontology,
      playlist_id: null,
      availability_status: 'full_available',
      total_original_parts: 5,
      total_duration_sec: 3600,
    };
    const sp3: Special = {
      ...sp1,
      special_id: 'sp-s3',
      title_ko: '추격전',
      era_id: 'era-4-golden-6',
      episode_ids: [ep2009.episode_id],
      episode_count: 1,
      start_date: '2009-09-05',
      end_date: '2009-09-05',
    };

    let state = createEmptyWatchState();
    state = toggleEpisodeWatched(state, ep2005, true);
    state = togglePartWatched(state, ep2005b, 1, true);

    const sp1Stat = getSpecialCompletionStat(state, sp1, [ep2005, ep2005b]);
    expect(sp1Stat).toMatchObject({
      specialId: 'sp-s1',
      totalCount: 2,
      watchedCount: 1,
      inProgressCount: 1,
      unwatchedCount: 0,
      hasStarted: true,
      isCompleted: false,
      completionRate: 0.5,
    });

    const spStats = getSpecialCompletionStats(state, [sp1, sp3], [ep2005, ep2005b, ep2009]);
    expect(spStats[1]).toMatchObject({
      specialId: 'sp-s3',
      watchedCount: 0,
      hasStarted: false,
      isCompleted: false,
    });

    const yearStats = getYearCompletionStats(state, [ep2005, ep2005b, ep2009]);
    expect(yearStats).toEqual([
      {
        year: 2005,
        totalCount: 2,
        watchedCount: 1,
        inProgressCount: 1,
        unwatchedCount: 0,
        completionRate: 0.5,
      },
      {
        year: 2009,
        totalCount: 1,
        watchedCount: 0,
        inProgressCount: 0,
        unwatchedCount: 1,
        completionRate: 0,
      },
    ]);
  });
});
