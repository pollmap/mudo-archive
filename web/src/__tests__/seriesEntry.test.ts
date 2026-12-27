import { afterEach, describe, expect, it } from 'vitest';
import type { ArchiveDataset, Episode, Era, OntologyConfig, PlaylistEntry, Special } from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import {
  buildOrderedSpecialArc,
  buildSeriesEntryUnits,
  buildUnitLinkPlan,
  getEraCastMembers,
  getPartOrdinalInfo,
  getSpecialCastMembers,
  resolveEpisodeSeriesEntry,
  resolveSpecialEntry,
} from '../lib/seriesEntry';

function makeOntology(): OntologyConfig {
  return {
    axes: {
      format: [{ id: 'chase', label_ko: '추격전', description_ko: '추격전' }],
      themes: [{ id: 'betrayal_mindgame', label_ko: '배신·심리전', description_ko: '심리전' }],
      members_focus: [{ id: 'group_all', label_ko: '단체', description_ko: '단체' }],
      mood: [{ id: 'high_tension', label_ko: '고긴장', description_ko: '고긴장' }],
      viewing_context: [{ id: 'binge_arc', label_ko: '몰아보기', description_ko: '몰아보기' }],
      intensity: [{ id: 'high_focus', label_ko: '고몰입', description_ko: '고몰입' }],
    },
    taste_questions: [],
  };
}

function makeEp(
  num: number,
  opts: {
    specialId?: string | null;
    status?: Episode['youtube']['availability_status'];
    partIndices?: number[];
    titleKo?: string;
    airDate?: string;
    castMembers?: string[];
    episodePlaylistId?: string | null;
    specialPlaylistId?: string | null;
    eraId?: string;
  } = {}
): Episode {
  const epId = `ic-s03-e${String(num).padStart(3, '0')}`;
  const status = opts.status ?? 'full_available';
  const indices = status === 'unavailable_on_youtube' ? [] : (opts.partIndices ?? [1, 2]);
  const parts = indices.map((partIdx) => ({
    video_id: `vid_${num}_p${partIdx}`,
    part_index: partIdx,
    title: `${opts.titleKo ?? `테스트 ${num}`} ${partIdx}편`,
    channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
    channel_name: '올끌',
    duration_sec: 900,
    tier: 'original_full_part' as const,
    match_confidence: 0.99,
    match_reason: 'exact',
  }));

  return {
    episode_id: epId,
    global_number: num + 53,
    era_id: opts.eraId ?? 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: num,
    air_date: opts.airDate ?? `2011-09-${String((num % 28) + 1).padStart(2, '0')}`,
    title_ko: opts.titleKo ?? `테스트 에피소드 ${num}`,
    title_en: `Test Episode ${num}`,
    ko_source: 'curated_ko',
    special_id: opts.specialId === undefined ? null : opts.specialId,
    synopsis_ko: `테스트 줄거리 ${num}`,
    synopsis_en: `Test synopsis ${num}`,
    filming_locations: ['서울'],
    cast_members: opts.castMembers ?? ['유재석', '박명수'],
    guests: [],
    runtime_min_est: 70,
    ontology: {
      format: ['chase'],
      themes: ['betrayal_mindgame'],
      members_focus: ['group_all'],
      mood: ['high_tension'],
      viewing_context: ['binge_arc'],
      intensity: 'high_focus',
    },
    relations: {
      prev_episode_id: null,
      next_episode_id: null,
      sequel_ids: [],
      related_special_ids: [],
    },
    youtube: {
      availability_status: status,
      canonical_tier: status === 'unavailable_on_youtube' ? 'unavailable' : 'original_full_part',
      episode_playlist_id: opts.episodePlaylistId ?? null,
      special_playlist_id: opts.specialPlaylistId ?? null,
      parts,
      dedup_removed_count: 0,
    },
  };
}

function makeSpecial(
  id: string,
  titleKo: string,
  episodes: Episode[],
  overrides: Partial<Special> = {}
): Special {
  return {
    special_id: id,
    title_ko: titleKo,
    summary_ko: `${titleKo} 요약`,
    era_id: episodes[0]?.era_id ?? 'era-4-golden-6',
    episode_ids: episodes.map((e) => e.episode_id),
    episode_count: episodes.length,
    start_date: episodes[0]?.air_date ?? '2011-09-01',
    end_date: episodes[episodes.length - 1]?.air_date ?? '2011-09-08',
    ontology: episodes[0].ontology,
    playlist_id: null,
    availability_status: 'full_available',
    total_original_parts: episodes.reduce((s, e) => s + e.youtube.parts.length, 0),
    total_duration_sec: episodes.length * 1800,
    ...overrides,
  };
}

function makeDataset(
  episodes: Episode[],
  specials: Special[],
  playlists: PlaylistEntry[] = []
): ArchiveDataset {
  const era: Era = {
    era_id: 'era-4-golden-6',
    name_ko: '6~7인 황금기',
    short_label: '4기 황금기',
    start_date: '2008-06-07',
    end_date: '2012-07-21',
    episode_count: episodes.length,
    summary_ko: '전성기',
    core_cast: ['유재석', '박명수'],
  };

  return {
    eras: [era],
    ontology: makeOntology(),
    specials,
    episodes,
    youtubeCatalog: [],
    playlists,
    coverageReport: {
      generated_at: '2026-12-27T00:00:00Z',
      total_episodes: episodes.length,
      status_counts: {
        full_available: episodes.filter((e) => e.youtube.availability_status === 'full_available').length,
        partial_available: episodes.filter((e) => e.youtube.availability_status === 'partial_available').length,
        segmented_only: episodes.filter((e) => e.youtube.availability_status === 'segmented_only').length,
        unavailable_on_youtube: episodes.filter((e) => e.youtube.availability_status === 'unavailable_on_youtube').length,
      },
      tier_counts: {
        original_full_part: episodes.length,
        original_single_full: 0,
        original_segmented_playlist: 0,
        edited_highlight: 0,
        edited_compilation: 0,
        unavailable: 0,
      },
      total_youtube_videos_scanned: 10,
      unique_catalog_videos: 10,
      dedup_removed_total: 0,
      excluded_edited_count: 0,
      excluded_live_or_invalid_count: 0,
      unmatched_episode_ids: [],
      ko_source_counts: {
        youtube_official: 0,
        kowiki: 0,
        curated_ko: episodes.length,
        enwiki_localized: 0,
      },
    },
  };
}

describe('seriesEntry engine (no WatchState)', () => {
  afterEach(() => {
    clearDatasetCache();
  });

  it('always resolves multi-part specials cold-start to Part 1 regardless of which episode is queried', () => {
    const ep1 = makeEp(101, { specialId: 'sp-arc', titleKo: '연작 (1)' });
    const ep2 = makeEp(102, { specialId: 'sp-arc', titleKo: '연작 (2)' });
    const ep3 = makeEp(103, { specialId: 'sp-arc', titleKo: '연작 (3)' });
    const special = makeSpecial('sp-arc', '연작 특집', [ep1, ep2, ep3]);
    const dataset = makeDataset([ep1, ep2, ep3], [special]);
    setDatasetForTest(dataset);

    const resolved = resolveSpecialEntry(special, [ep3, ep1, ep2], dataset);
    expect(resolved.orderedArc.map((e) => e.episode_id)).toEqual([
      'ic-s03-e101',
      'ic-s03-e102',
      'ic-s03-e103',
    ]);
    expect(resolved.firstEpisode?.episode_id).toBe('ic-s03-e101');
    expect(resolved.entryEpisode?.episode_id).toBe('ic-s03-e101');
    expect(resolved.activeEpisode?.episode_id).toBe('ic-s03-e101');
    expect(resolved.entryPartIndex).toBe(1);
    expect(resolved.totalCount).toBe(3);
    expect(resolved.isMultiPart).toBe(true);
    expect(resolved.isEntryPlayable).toBe(true);
    expect(resolved.isEntryOriginalFull).toBe(true);

    // Querying from Part 3 still resolves to Part 1
    const fromPart3 = resolveEpisodeSeriesEntry(ep3, dataset);
    expect(fromPart3).not.toBeNull();
    expect(fromPart3!.entryEpisode?.episode_id).toBe('ic-s03-e101');

    // Episode without special_id returns null
    const standalone = makeEp(104, { specialId: null });
    expect(resolveEpisodeSeriesEntry(standalone, dataset)).toBeNull();
  });

  it('prepends co-aired entry_episode_id at index 0 for specials whose Part 1 aired in a preceding special', () => {
    const ep268 = makeEp(268, { specialId: 'sp-speed-2011', titleKo: '스피드 특집 (3) · 하나마나 (1)' });
    const ep269 = makeEp(269, { specialId: 'sp-hanamana-3', titleKo: '하나마나 시즌3 (2)' });
    const spSpeed = makeSpecial('sp-speed-2011', '스피드 특집', [ep268]);
    const spHana = makeSpecial('sp-hanamana-3', '하나마나 시즌3', [ep269], {
      entry_episode_id: 'ic-s03-e268',
      co_aired_special_ids: ['sp-speed-2011'],
    });
    const dataset = makeDataset([ep268, ep269], [spSpeed, spHana]);
    setDatasetForTest(dataset);

    const ordered = buildOrderedSpecialArc(spHana, [ep269], dataset);
    expect(ordered.map((e) => e.episode_id)).toEqual(['ic-s03-e268', 'ic-s03-e269']);

    const resolved = resolveSpecialEntry(spHana, [ep269], dataset);
    expect(resolved.entryEpisode?.episode_id).toBe('ic-s03-e268');
    expect(resolved.isMultiPart).toBe(true);
  });

  it('filters series-entry units by requireEntryOriginalFull and avoids double-counting 1-episode specials', () => {
    const badEp1 = makeEp(1, { specialId: 'sp-bad-entry', status: 'unavailable_on_youtube', titleKo: '1화 미등록' });
    const goodEp2 = makeEp(2, { specialId: 'sp-bad-entry', status: 'full_available', titleKo: '2화 완편' });
    const spBadEntry = makeSpecial('sp-bad-entry', '1화 미등록 특집', [badEp1, goodEp2], {
      availability_status: 'partial_available',
    });

    const okEp1 = makeEp(3, { specialId: 'sp-good-entry', status: 'full_available', titleKo: '좋은 1화' });
    const okEp2 = makeEp(4, { specialId: 'sp-good-entry', status: 'full_available', titleKo: '좋은 2화' });
    const spGoodEntry = makeSpecial('sp-good-entry', '좋은 특집', [okEp1, okEp2]);

    const singleSpecialEp = makeEp(5, { specialId: 'sp-single', status: 'full_available', titleKo: '단편 특집' });
    const spSingle = makeSpecial('sp-single', '단편 특집', [singleSpecialEp]);

    const dataset = makeDataset(
      [badEp1, goodEp2, okEp1, okEp2, singleSpecialEp],
      [spBadEntry, spGoodEntry, spSingle]
    );
    const units = buildSeriesEntryUnits(dataset);

    expect(units.map((u) => u.id)).toEqual(['sp-good-entry', 'ic-s03-e005']);
    expect(units[0].kind).toBe('special');
    expect(units[0].entryEpisode.episode_id).toBe('ic-s03-e003');
    expect(units[1].kind).toBe('episode');

    const includeAll = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: false });
    expect(includeAll.map((u) => u.id)).toEqual(['sp-bad-entry', 'sp-good-entry', 'ic-s03-e005']);
  });

  it('buildUnitLinkPlan delegates multi-part specials to buildSpecialLinkPlan (respecting reverse order & playlist) and single episodes to buildEpisodeLinkPlan without leaking special_playlist_id', () => {
    // 1) Chronological multi-part special with playlist_id -> Level 1 playlist
    const m1 = makeEp(10, { specialId: 'sp-chrono', specialPlaylistId: 'PL_CHRONO' });
    const m2 = makeEp(11, { specialId: 'sp-chrono', specialPlaylistId: 'PL_CHRONO' });
    const spChrono = makeSpecial('sp-chrono', '정순 연작', [m1, m2], {
      playlist_id: 'PL_CHRONO',
    });

    // 2) Reverse-order multi-part special -> Level 2 chronological watch_videos queue
    const r1 = makeEp(20, { specialId: 'sp-rev', specialPlaylistId: 'PL_REVERSE' });
    const r2 = makeEp(21, { specialId: 'sp-rev', specialPlaylistId: 'PL_REVERSE' });
    const spRev = makeSpecial('sp-rev', '역순 연작', [r1, r2], {
      playlist_id: 'PL_REVERSE',
    });
    const revPlaylist: PlaylistEntry = {
      playlist_id: 'PL_REVERSE',
      title: '역순 재생목록',
      channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
      channel_name: '올끌',
      kind: 'curated_official_special',
      verified_official_only: true,
      special_id: 'sp-rev',
      episode_id: null,
      video_ids: ['vid_21_p1', 'vid_21_p2', 'vid_20_p1', 'vid_20_p2'],
      item_count: 4,
      total_duration_sec: 3600,
      is_reverse_order: true,
    };

    // 3) Single-episode unit whose episode carries special_playlist_id -> MUST NOT leak PL_LEAK_GUARD
    const singleEp = makeEp(30, {
      specialId: 'sp-single-leak-test',
      specialPlaylistId: 'PL_LEAK_GUARD',
      episodePlaylistId: null,
    });
    const spSingle = makeSpecial('sp-single-leak-test', '단편 테스트', [singleEp], {
      playlist_id: 'PL_LEAK_GUARD',
    });

    const dataset = makeDataset(
      [m1, m2, r1, r2, singleEp],
      [spChrono, spRev, spSingle],
      [revPlaylist]
    );
    setDatasetForTest(dataset);

    const units = buildSeriesEntryUnits(dataset);
    const chronoUnit = units.find((u) => u.id === 'sp-chrono')!;
    const revUnit = units.find((u) => u.id === 'sp-rev')!;
    const singleUnit = units.find((u) => u.id === 'ic-s03-e030')!;

    const chronoHttps = buildUnitLinkPlan(chronoUnit, 'https');
    expect(chronoHttps.level).toBe(1);
    expect(chronoHttps.playlistId).toBe('PL_CHRONO');
    expect(chronoHttps.primaryUrl).toBe('https://www.youtube.com/playlist?list=PL_CHRONO');

    const chronoIntent = buildUnitLinkPlan(chronoUnit, 'android_intent');
    expect(chronoIntent.primaryUrl).toBe(
      'intent://www.youtube.com/playlist?list=PL_CHRONO#Intent;package=com.google.android.youtube;scheme=https;end'
    );

    const revHttps = buildUnitLinkPlan(revUnit, 'https');
    expect(revHttps.level).toBe(2);
    expect(revHttps.playlistId).toBeNull();
    expect(revHttps.primaryUrl).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_20_p1,vid_20_p2,vid_21_p1,vid_21_p2'
    );

    // /watch_videos stays HTTPS even in android_intent mode
    const revIntent = buildUnitLinkPlan(revUnit, 'android_intent');
    expect(revIntent.primaryUrl).toBe(revHttps.primaryHttpsUrl);

    const singlePlan = buildUnitLinkPlan(singleUnit, 'https');
    expect(singlePlan.level).toBe(2);
    expect(singlePlan.playlistId).toBeNull();
    expect(singlePlan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=vid_30_p1,vid_30_p2');
    expect(singlePlan.primaryUrl).not.toContain('PL_LEAK_GUARD');

    // Also guard a 1-episode unit with kind: 'special' & orderedArc.length === 1
    const oneEpSpecialUnit = {
      ...singleUnit,
      kind: 'special' as const,
      id: 'sp-single-leak-test',
      special: spSingle,
      orderedArc: [singleEp],
    };
    const oneEpSpecialPlan = buildUnitLinkPlan(oneEpSpecialUnit, 'https');
    expect(oneEpSpecialPlan.playlistId).toBeNull();
    expect(oneEpSpecialPlan.primaryUrl).not.toContain('PL_LEAK_GUARD');
  });

  it('collects cast members via getSpecialCastMembers & getEraCastMembers and normalizes ordinals via getPartOrdinalInfo', () => {
    const ep1 = makeEp(201, {
      specialId: 'sp-cast',
      castMembers: ['유재석', '박명수', ' 정준하 '],
      partIndices: [4, 5, 6],
    });
    const ep2 = makeEp(202, {
      specialId: 'sp-cast',
      castMembers: ['박명수', '노홍철', '하하'],
    });
    const special = makeSpecial('sp-cast', '출연진 테스트', [ep1, ep2]);
    const dataset = makeDataset([ep1, ep2], [special]);
    setDatasetForTest(dataset);

    expect(getSpecialCastMembers(special, dataset)).toEqual([
      '유재석',
      '박명수',
      '정준하',
      '노홍철',
      '하하',
    ]);
    expect(getSpecialCastMembers(special, [ep2, ep1])).toEqual([
      '유재석',
      '박명수',
      '정준하',
      '노홍철',
      '하하',
    ]);

    const era: Era = {
      era_id: 'era-4-golden-6',
      name_ko: '황금기',
      short_label: '4기',
      start_date: '2008-06-07',
      end_date: '2012-07-21',
      episode_count: 2,
      summary_ko: '황금기',
      core_cast: ['유재석', ' 정형돈 '],
    };
    expect(getEraCastMembers(era, [ep2, ep1])).toEqual([
      '유재석',
      '정형돈',
      '박명수',
      '정준하',
      '노홍철',
      '하하',
    ]);

    expect(getPartOrdinalInfo(ep1, 4)).toEqual({ ordinal: 1, total: 3, rawPartIndex: 4 });
    expect(getPartOrdinalInfo(ep1, 5)).toEqual({ ordinal: 2, total: 3, rawPartIndex: 5 });
    expect(getPartOrdinalInfo(ep1, 6)).toEqual({ ordinal: 3, total: 3, rawPartIndex: 6 });
  });
});
