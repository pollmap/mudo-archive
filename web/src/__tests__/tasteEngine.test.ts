import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode, OntologyConfig, Special } from '../types/archive';
import {
  clearDatasetCache,
  getDatasetSync,
  getEpisodeById,
  getEpisodesForSpecial,
  getEraById,
  getPlaylistById,
  getSpecialById,
  loadArchiveDataset,
  setDatasetForTest,
} from '../lib/dataLoader';
import { buildTasteRecommendationQueue, recommendByTaste } from '../lib/tasteEngine';
import { createEmptyWatchState, toggleEpisodeWatched, togglePartWatched } from '../lib/watchStore';

function buildTestOntology(): OntologyConfig {
  return {
    axes: {
      format: [
        { id: 'chase', label_ko: '추격전·심리전', description_ko: '꼬리잡기 및 심리전' },
        { id: 'music_festival', label_ko: '가요제·음악·공연', description_ko: '음악 특집' },
        { id: 'sitcom_skit', label_ko: '상황극·콩트', description_ko: '무한상사 등 콩트' },
      ],
      themes: [
        { id: 'betrayal_mindgame', label_ko: '배신·두뇌싸움', description_ko: '속고 속이는 두뇌전' },
        { id: 'nostalgia_retro', label_ko: '레트로·90년대', description_ko: '추억 소환' },
        { id: 'character_chemistry', label_ko: '멤버 관계성', description_ko: '티키타카' },
      ],
      members_focus: [
        { id: 'hawasu', label_ko: '하와수', description_ko: '박명수·정준하 콤비' },
        { id: 'nomad_chul', label_ko: '찌롱이·사기꾼 라인', description_ko: '노홍철·하하 라인' },
        { id: 'group_all', label_ko: '단체 케미', description_ko: '전 멤버 호흡' },
      ],
      mood: [
        { id: 'high_tension', label_ko: '도파민·긴장감', description_ko: '몰입감 높은 긴장' },
        { id: 'comfort_laugh', label_ko: '편안한 웃음', description_ko: '밥친구' },
        { id: 'touching_warm', label_ko: '감동·울컥', description_ko: '여운이 남는 감동' },
      ],
      viewing_context: [
        { id: 'binge_arc', label_ko: '주말 몰아보기', description_ko: '장편 서사' },
        { id: 'meal_companion', label_ko: '밥친구 1편', description_ko: '가볍게 한 편' },
      ],
      intensity: [
        { id: 'high_focus', label_ko: '고몰입', description_ko: '집중 시청' },
        { id: 'background_easy', label_ko: '틀어두기 좋음', description_ko: '가벼운 시청' },
      ],
    },
    taste_questions: [
      {
        question_id: 'q1_mood',
        step_order: 1,
        prompt_ko: '오늘 끌리는 분위기는?',
        multi_select: false,
        options: [
          {
            option_id: 'opt_chase',
            label_ko: '도파민 추격전',
            hint_ko: '긴장감과 배신',
            tag_weights: { chase: 5, betrayal_mindgame: 4, high_tension: 4, high_focus: 2 },
          },
          {
            option_id: 'opt_comfort',
            label_ko: '밥친구 편한 웃음',
            hint_ko: '티키타카 콩트',
            tag_weights: { sitcom_skit: 4, comfort_laugh: 5, meal_companion: 3, background_easy: 2 },
          },
          {
            option_id: 'opt_music',
            label_ko: '음악·추억·감동',
            hint_ko: '레트로와 공연',
            tag_weights: { music_festival: 5, nostalgia_retro: 4, touching_warm: 4 },
          },
        ],
      },
      {
        question_id: 'q3_member',
        step_order: 3,
        prompt_ko: '끌리는 멤버 조합은?',
        multi_select: false,
        options: [
          {
            option_id: 'opt_chul',
            label_ko: '노홍철·하하 사기꾼 라인',
            hint_ko: '속고 속이는 심리전',
            tag_weights: { nomad_chul: 4, betrayal_mindgame: 2 },
          },
          {
            option_id: 'opt_hawasu',
            label_ko: '하와수 티키타카',
            hint_ko: '박명수·정준하',
            tag_weights: { hawasu: 4, character_chemistry: 2 },
          },
        ],
      },
      {
        question_id: 'q4_era',
        step_order: 4,
        prompt_ko: '선호하는 시대 감성은?',
        multi_select: false,
        options: [
          {
            option_id: 'opt_golden',
            label_ko: '전성기 황금기 08~12',
            hint_ko: '6~7인 황금기',
            tag_weights: {},
            era_ids: ['era-4-golden-6'],
          },
          {
            option_id: 'opt_10th',
            label_ko: '대형기획 13~18',
            hint_ko: '완성형 프로젝트',
            tag_weights: {},
            era_ids: ['era-5-10th-anniv'],
          },
          {
            option_id: 'any_era',
            label_ko: '시대 상관없이 취향 우선',
            hint_ko: '전체 시대',
            tag_weights: {},
            era_ids: ['era-4-golden-6', 'era-5-10th-anniv'],
          },
        ],
      },
    ],
  };
}

function buildTestDataset(): ArchiveDataset {
  const episodes: Episode[] = [
    {
      episode_id: 'ic-s03-e169',
      global_number: 222,
      era_id: 'era-4-golden-6',
      season_number: 3,
      season_label: '무한도전 본편',
      episode_number: 169,
      air_date: '2009-09-05',
      title_ko: '꼬리잡기 특집 (1)',
      title_en: 'Tail Catching #1',
      ko_source: 'curated_ko',
      special_id: 'sp-tail-chase',
      synopsis_ko: '서울 시내를 누비며 서로의 꼬리를 쫓는 극한 추격전.',
      synopsis_en: 'Tail catching chase.',
      filming_locations: ['서울'],
      cast_members: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '길', '전진'],
      guests: [],
      runtime_min_est: 75,
      ontology: {
        format: ['chase'],
        themes: ['betrayal_mindgame'],
        members_focus: ['nomad_chul', 'group_all'],
        mood: ['high_tension'],
        viewing_context: ['binge_arc'],
        intensity: 'high_focus',
      },
      relations: {
        prev_episode_id: null,
        next_episode_id: 'ic-s03-e170',
        sequel_ids: [],
        related_special_ids: [],
      },
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [
          {
            video_id: 'tail_e1_p1',
            part_index: 1,
            title: '꼬리잡기 1화 1편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
          {
            video_id: 'tail_e1_p2',
            part_index: 2,
            title: '꼬리잡기 1화 2편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    },
    {
      episode_id: 'ic-s03-e170',
      global_number: 223,
      era_id: 'era-4-golden-6',
      season_number: 3,
      season_label: '무한도전 본편',
      episode_number: 170,
      air_date: '2009-09-12',
      title_ko: '꼬리잡기 특집 (2)',
      title_en: 'Tail Catching #2',
      ko_source: 'curated_ko',
      special_id: 'sp-tail-chase',
      synopsis_ko: '반전에 반전을 거듭하는 꼬리잡기 결말.',
      synopsis_en: 'Tail catching finale.',
      filming_locations: ['서울'],
      cast_members: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '길', '전진'],
      guests: [],
      runtime_min_est: 75,
      ontology: {
        format: ['chase'],
        themes: ['betrayal_mindgame'],
        members_focus: ['nomad_chul', 'group_all'],
        mood: ['high_tension'],
        viewing_context: ['binge_arc'],
        intensity: 'high_focus',
      },
      relations: {
        prev_episode_id: 'ic-s03-e169',
        next_episode_id: null,
        sequel_ids: [],
        related_special_ids: [],
      },
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [
          {
            video_id: 'tail_e2_p1',
            part_index: 1,
            title: '꼬리잡기 2화 1편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    },
    {
      episode_id: 'ic-s03-e250',
      global_number: 303,
      era_id: 'era-4-golden-6',
      season_number: 3,
      season_label: '무한도전 본편',
      episode_number: 250,
      air_date: '2011-05-21',
      title_ko: '무한상사 야유회',
      title_en: 'Infinite Company Picnic',
      ko_source: 'curated_ko',
      special_id: null,
      synopsis_ko: '유 부장과 박 차장, 정 과장의 현실 직장 콩트.',
      synopsis_en: 'Office skit.',
      filming_locations: ['경기도'],
      cast_members: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하', '길'],
      guests: [],
      runtime_min_est: 70,
      ontology: {
        format: ['sitcom_skit'],
        themes: ['character_chemistry'],
        members_focus: ['hawasu', 'group_all'],
        mood: ['comfort_laugh'],
        viewing_context: ['meal_companion'],
        intensity: 'background_easy',
      },
      relations: {
        prev_episode_id: null,
        next_episode_id: null,
        sequel_ids: [],
        related_special_ids: [],
      },
      youtube: {
        availability_status: 'partial_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [
          {
            video_id: 'mudo_office_p1',
            part_index: 1,
            title: '무한상사 야유회 1편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 900,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    },
    {
      episode_id: 'ic-s03-e410',
      global_number: 463,
      era_id: 'era-5-10th-anniv',
      season_number: 3,
      season_label: '무한도전 본편',
      episode_number: 410,
      air_date: '2014-12-27',
      title_ko: '토요일 토요일은 가수다 (1)',
      title_en: 'Totoga #1',
      ko_source: 'kowiki',
      special_id: 'sp-totoga',
      synopsis_ko: '90년대 레전드 가수들이 총출동한 대규모 추억 콘서트.',
      synopsis_en: '90s music special.',
      filming_locations: ['일산 MBC'],
      cast_members: ['유재석', '박명수', '정준하', '정형돈', '하하'],
      guests: ['S.E.S.', '터보', '김건모'],
      runtime_min_est: 80,
      ontology: {
        format: ['music_festival'],
        themes: ['nostalgia_retro'],
        members_focus: ['group_all'],
        mood: ['touching_warm'],
        viewing_context: ['binge_arc'],
        intensity: 'background_easy',
      },
      relations: {
        prev_episode_id: null,
        next_episode_id: null,
        sequel_ids: [],
        related_special_ids: [],
      },
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_TOTOGA',
        parts: [
          {
            video_id: 'totoga_p1',
            part_index: 1,
            special_playlist_index: 1,
            title: '토토가 1편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1800,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    },
  ];

  const specials: Special[] = [
    {
      special_id: 'sp-tail-chase',
      title_ko: '꼬리잡기 특집',
      summary_ko: '서울 도심 속 꼬리를 물고 물리는 심리 추격전',
      era_id: 'era-4-golden-6',
      episode_ids: ['ic-s03-e169', 'ic-s03-e170'],
      episode_count: 2,
      start_date: '2009-09-05',
      end_date: '2009-09-12',
      ontology: episodes[0].ontology,
      playlist_id: null,
      availability_status: 'full_available',
      total_original_parts: 3,
      total_duration_sec: 3600,
    },
    {
      special_id: 'sp-totoga',
      title_ko: '토요일! 토요일은 가수다',
      summary_ko: '90년대 레전드 가수 소환 프로젝트',
      era_id: 'era-5-10th-anniv',
      episode_ids: ['ic-s03-e410'],
      episode_count: 1,
      start_date: '2014-12-27',
      end_date: '2014-12-27',
      ontology: episodes[3].ontology,
      playlist_id: 'PL_TOTOGA',
      availability_status: 'full_available',
      total_original_parts: 1,
      total_duration_sec: 1800,
    },
  ];

  return {
    eras: [
      {
        era_id: 'era-4-golden-6',
        name_ko: '6~7인 황금기',
        short_label: '황금기 08~12',
        start_date: '2008-06-07',
        end_date: '2012-07-21',
        episode_count: 179,
        summary_ko: '전성기 추격전·무한상사·가요제',
        core_cast: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하'],
      },
      {
        era_id: 'era-5-10th-anniv',
        name_ko: '10주년·대형 프로젝트기',
        short_label: '10주년 12~15',
        start_date: '2012-07-28',
        end_date: '2015-12-31',
        episode_count: 174,
        summary_ko: '토토가·선택2014 등 대형 프로젝트',
        core_cast: ['유재석', '박명수', '정준하', '정형돈', '하하'],
      },
    ],
    ontology: buildTestOntology(),
    specials,
    episodes,
    youtubeCatalog: [],
    playlists: [
      {
        playlist_id: 'PL_TOTOGA',
        title: '토토가 특집 모음',
        channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
        channel_name: '올끌',
        kind: 'curated_official_special',
        verified_official_only: true,
        special_id: 'sp-totoga',
        episode_id: null,
        video_ids: ['totoga_p1'],
        item_count: 1,
        total_duration_sec: 1800,
      },
    ],
    coverageReport: {
      generated_at: '2026-12-26T00:00:00Z',
      total_episodes: 4,
      status_counts: {
        full_available: 3,
        partial_available: 1,
        segmented_only: 0,
        unavailable_on_youtube: 0,
      },
      tier_counts: {
        original_full_part: 4,
        original_single_full: 0,
        original_segmented_playlist: 0,
        edited_highlight: 0,
        edited_compilation: 0,
        unavailable: 0,
      },
      total_youtube_videos_scanned: 10,
      unique_catalog_videos: 4,
      dedup_removed_total: 0,
      excluded_edited_count: 0,
      excluded_live_or_invalid_count: 0,
      unmatched_episode_ids: [],
      ko_source_counts: {
        youtube_official: 0,
        kowiki: 1,
        curated_ko: 3,
        enwiki_localized: 0,
      },
    },
  };
}

describe('dataLoader + tasteEngine', () => {
  let dataset: ArchiveDataset;

  beforeEach(() => {
    dataset = buildTestDataset();
    setDatasetForTest(dataset);
  });

  afterEach(() => {
    clearDatasetCache();
  });

  it('provides O(1) lookup helpers from injected test dataset and fetch loader', async () => {
    expect(getEpisodeById('ic-s03-e169')?.title_ko).toBe('꼬리잡기 특집 (1)');
    expect(getSpecialById('sp-tail-chase')?.title_ko).toBe('꼬리잡기 특집');
    expect(getEpisodesForSpecial('sp-tail-chase').map((e) => e.episode_id)).toEqual([
      'ic-s03-e169',
      'ic-s03-e170',
    ]);
    expect(getPlaylistById('PL_TOTOGA')?.item_count).toBe(1);
    expect(getEraById('era-4-golden-6')?.short_label).toBe('황금기 08~12');
    expect(getDatasetSync()?.episodes).toHaveLength(4);

    clearDatasetCache();
    expect(getDatasetSync()).toBeNull();

    const fileMap: Record<string, unknown> = {
      'eras.json': dataset.eras,
      'ontology.json': dataset.ontology,
      'specials.json': dataset.specials,
      'episodes.json': dataset.episodes,
      'youtube_catalog.json': dataset.youtubeCatalog,
      'playlists.json': dataset.playlists,
      'coverage_report.json': dataset.coverageReport,
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const fileName = url.split('/').pop() ?? '';
      return new Response(JSON.stringify(fileMap[fileName]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    try {
      const loaded = await loadArchiveDataset(true);
      expect(loaded.episodes).toHaveLength(4);
      expect(getEpisodeById('ic-s03-e410')?.title_ko).toBe('토요일 토요일은 가수다 (1)');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('scores ontology weights accurately and generates Korean reasons', () => {
    const watchState = createEmptyWatchState();
    const recs = recommendByTaste(
      dataset,
      {
        answers: {
          q1_mood: ['opt_chase'],
          q3_member: ['opt_chul'],
          q4_era: ['opt_golden'],
        },
        excludeWatched: true,
        onlyOriginalFull: false,
      },
      watchState
    );

    expect(recs.length).toBeGreaterThanOrEqual(2);
    expect(recs[0].id).toBe('sp-tail-chase');
    expect(recs[0].reasons.some((r) => r.includes('도파민 추격전'))).toBe(true);
    expect(recs[0].reasons.some((r) => r.includes('추격전·심리전'))).toBe(true);
    expect(recs[0].reason_summary).toContain('성향');
  });

  it('respects onlyOriginalFull and excludeWatched filters', () => {
    let watchState = createEmptyWatchState();
    // Standalone episode ic-s03-e250 is partial_available -> excluded when onlyOriginalFull is true
    const fullOnly = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_comfort'], q3_member: ['opt_hawasu'] },
        excludeWatched: true,
        onlyOriginalFull: true,
      },
      watchState
    );
    expect(fullOnly.some((r) => r.id === 'ic-s03-e250')).toBe(false);

    // Mark both episodes of sp-tail-chase as watched -> sp-tail-chase should disappear
    watchState = toggleEpisodeWatched(watchState, dataset.episodes[0], true);
    watchState = toggleEpisodeWatched(watchState, dataset.episodes[1], true);

    const unwatchedRecs = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: true,
        onlyOriginalFull: false,
      },
      watchState
    );
    expect(unwatchedRecs.some((r) => r.id === 'sp-tail-chase')).toBe(false);
  });

  it('builds an unwatched queue from recommendations skipping already watched parts', () => {
    let watchState = createEmptyWatchState();
    // Mark part 1 of ic-s03-e169 watched (so episode is in_progress, part 2 still unwatched)
    watchState = togglePartWatched(watchState, dataset.episodes[0], 1, true);

    const recs = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: true,
        onlyOriginalFull: true,
      },
      watchState,
      { limit: 2 }
    );

    const queue = buildTasteRecommendationQueue(recs, watchState, { excludeWatched: true });
    expect(queue.isAvailable).toBe(true);
    // tail_e1_p1 is skipped because part 1 was watched; tail_e1_p2, tail_e2_p1, totoga_p1 remain
    expect(queue.exportBundle.videoIds).toContain('tail_e1_p2');
    expect(queue.exportBundle.videoIds).toContain('tail_e2_p1');
    expect(queue.exportBundle.videoIds).not.toContain('tail_e1_p1');
  });

  it('does not add era bonus or era reason when any_era is selected', () => {
    const watchState = createEmptyWatchState();
    const withAnyEra = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'], q4_era: ['any_era'] },
        excludeWatched: false,
        onlyOriginalFull: false,
      },
      watchState
    );
    const withoutEra = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: false,
        onlyOriginalFull: false,
      },
      watchState
    );

    expect(withAnyEra[0].score).toBe(withoutEra[0].score);
    expect(withAnyEra.every((r) => !r.reasons.some((msg) => msg.includes('원하는 시대 감성')))).toBe(
      true
    );
  });

  it('includes segmented_only alongside full_available when onlyOriginalFull is true', () => {
    const segEp: Episode = {
      ...dataset.episodes[2],
      episode_id: 'ic-s03-e333',
      global_number: 386,
      episode_number: 333,
      title_ko: '분할 완편 특집',
      special_id: null,
      youtube: {
        availability_status: 'segmented_only',
        canonical_tier: 'original_segmented_playlist',
        episode_playlist_id: 'PL_SEG_333',
        special_playlist_id: null,
        parts: [
          {
            video_id: 'seg333_1',
            part_index: 1,
            title: '분할 1편',
            channel_id: 'UCiBr0bK06imaMbLc8sAEz0A',
            channel_name: 'MBCentertainment',
            duration_sec: 500,
            tier: 'original_segmented_playlist',
            match_confidence: 0.98,
            match_reason: 'segmented_playlist',
          },
        ],
        dedup_removed_count: 0,
      },
    };
    const segSpecial: Special = {
      special_id: 'sp-seg-multi',
      title_ko: '분할 연작 특집',
      summary_ko: '회차 분할 재생목록 완편 연작입니다.',
      era_id: 'era-4-golden-6',
      episode_ids: ['ic-s03-e334', 'ic-s03-e335'],
      episode_count: 2,
      start_date: '2011-06-04',
      end_date: '2011-06-11',
      ontology: segEp.ontology,
      playlist_id: null,
      availability_status: 'segmented_only',
      total_original_parts: 2,
      total_duration_sec: 1000,
    };
    const segMultiEp1: Episode = {
      ...segEp,
      episode_id: 'ic-s03-e334',
      global_number: 387,
      episode_number: 334,
      special_id: 'sp-seg-multi',
    };
    const segMultiEp2: Episode = {
      ...segEp,
      episode_id: 'ic-s03-e335',
      global_number: 388,
      episode_number: 335,
      special_id: 'sp-seg-multi',
    };

    const customDataset: ArchiveDataset = {
      ...dataset,
      episodes: [...dataset.episodes, segEp, segMultiEp1, segMultiEp2],
      specials: [...dataset.specials, segSpecial],
    };
    setDatasetForTest(customDataset);

    const recs = recommendByTaste(
      customDataset,
      {
        answers: { q1_mood: ['opt_comfort'], q3_member: ['opt_hawasu'] },
        excludeWatched: false,
        onlyOriginalFull: true,
      },
      createEmptyWatchState(),
      { limit: 10 }
    );

    const ids = recs.map((r) => r.id);
    // segmented_only standalone & multi-part special MUST be included
    expect(ids).toContain('ic-s03-e333');
    expect(ids).toContain('sp-seg-multi');
    // full_available still included
    expect(ids).toContain('sp-tail-chase');
    // partial_available ic-s03-e250 still excluded
    expect(ids).not.toContain('ic-s03-e250');
  });

  it('activates standalone branch for episode_count === 1 specials without double-counting', () => {
    const watchState = createEmptyWatchState();
    // sp-totoga in test dataset has episode_count === 1 (episode ic-s03-e410)
    const withStandalone = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_music'] },
        excludeWatched: false,
        onlyOriginalFull: false,
      },
      watchState,
      { limit: 10, includeSpecials: true, includeStandaloneEpisodes: true }
    );

    const totogaEntries = withStandalone.filter(
      (r) => r.id === 'sp-totoga' || r.id === 'ic-s03-e410'
    );
    // Must not double-count as both special and episode
    expect(totogaEntries).toHaveLength(1);
    expect(totogaEntries[0].kind).toBe('episode');
    expect(totogaEntries[0].id).toBe('ic-s03-e410');

    const withoutStandalone = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_music'] },
        excludeWatched: false,
        onlyOriginalFull: false,
      },
      watchState,
      { limit: 10, includeSpecials: true, includeStandaloneEpisodes: false }
    );
    expect(withoutStandalone.some((r) => r.id === 'ic-s03-e410')).toBe(false);
    expect(withoutStandalone.some((r) => r.id === 'sp-totoga')).toBe(false);
  });

  it('populates specialEpisodes, entryEpisode (Part 1), and resumeEpisode across cold-start and resume states', () => {
    const watchState = createEmptyWatchState();
    const coldRecs = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: true,
        onlyOriginalFull: true,
      },
      watchState
    );
    const tailCold = coldRecs.find((r) => r.id === 'sp-tail-chase')!;
    expect(tailCold).toBeDefined();
    expect(tailCold.entryEpisode?.episode_id).toBe('ic-s03-e169');
    expect(tailCold.specialEpisodes?.map((e) => e.episode_id)).toEqual([
      'ic-s03-e169',
      'ic-s03-e170',
    ]);
    expect(tailCold.resumeEpisode).toBeUndefined();
    expect(tailCold.episodes[0].episode_id).toBe('ic-s03-e169');

    // After watching Part 1, resumeEpisode points to Part 2 while entryEpisode stays Part 1
    const afterEp1 = toggleEpisodeWatched(watchState, dataset.episodes[0], true);
    const resumeRecs = recommendByTaste(
      dataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: true,
        onlyOriginalFull: true,
      },
      afterEp1
    );
    const tailResume = resumeRecs.find((r) => r.id === 'sp-tail-chase')!;
    expect(tailResume.entryEpisode?.episode_id).toBe('ic-s03-e169');
    expect(tailResume.resumeEpisode?.episode_id).toBe('ic-s03-e170');
    expect(tailResume.specialEpisodes?.map((e) => e.episode_id)).toEqual([
      'ic-s03-e169',
      'ic-s03-e170',
    ]);
    expect(tailResume.episodes.map((e) => e.episode_id)).toEqual(['ic-s03-e170']);
  });

  it('rejects multi-part specials whose entryEpisode (Part 1) is not original-full when onlyOriginalFull is true', () => {
    const unplayableEp1: Episode = {
      ...dataset.episodes[0],
      episode_id: 'ic-s03-e501',
      global_number: 554,
      episode_number: 501,
      special_id: 'sp-broken-part1',
      youtube: {
        ...dataset.episodes[0].youtube,
        availability_status: 'partial_available',
      },
    };
    const playableEp2: Episode = {
      ...dataset.episodes[1],
      episode_id: 'ic-s03-e502',
      global_number: 555,
      episode_number: 502,
      special_id: 'sp-broken-part1',
      youtube: {
        ...dataset.episodes[1].youtube,
        availability_status: 'full_available',
      },
    };
    const brokenSp: Special = {
      ...dataset.specials[0],
      special_id: 'sp-broken-part1',
      title_ko: '1화 부분 특집',
      episode_ids: ['ic-s03-e501', 'ic-s03-e502'],
      episode_count: 2,
      availability_status: 'full_available',
    };

    const customDataset: ArchiveDataset = {
      ...dataset,
      episodes: [...dataset.episodes, unplayableEp1, playableEp2],
      specials: [...dataset.specials, brokenSp],
    };
    setDatasetForTest(customDataset);

    const recs = recommendByTaste(
      customDataset,
      {
        answers: { q1_mood: ['opt_chase'] },
        excludeWatched: false,
        onlyOriginalFull: true,
      },
      createEmptyWatchState(),
      { limit: 10 }
    );
    expect(recs.some((r) => r.id === 'sp-broken-part1')).toBe(false);
  });
});
