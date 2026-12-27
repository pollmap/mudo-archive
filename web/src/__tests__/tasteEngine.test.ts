import fs from 'node:fs';
import path from 'node:path';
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
import {
  getCandidatesForMood,
  isOriginalFullStatus,
  MOOD_PRESETS,
  pickMoodRecommendations,
  toMoodRecommendation,
} from '../lib/tasteEngine';

function buildTestOntology(): OntologyConfig {
  return {
    axes: {
      format: [
        { id: 'chase', label_ko: '추격전·심리전', description_ko: '추격전' },
        { id: 'music_festival', label_ko: '가요제·음악·공연', description_ko: '가요제' },
        { id: 'sitcom_skit', label_ko: '상황극·콩트', description_ko: '콩트' },
        { id: 'long_project', label_ko: '장기 도전', description_ko: '장기 프로젝트' },
        { id: 'travel_variety', label_ko: '해외·여행', description_ko: '해외 특집' },
        { id: 'talk_studio', label_ko: '스튜디오·토크', description_ko: '토크' },
        { id: 'documentary_empathy', label_ko: '다큐·감동', description_ko: '감동' },
      ],
      themes: [
        { id: 'betrayal_mindgame', label_ko: '배신·두뇌싸움', description_ko: '두뇌전' },
        { id: 'history_culture', label_ko: '역사·문화', description_ko: '역사' },
      ],
      members_focus: [{ id: 'group_all', label_ko: '단체 케미', description_ko: '전체 멤버' }],
      mood: [{ id: 'comfort_laugh', label_ko: '편안한 웃음', description_ko: '웃음' }],
      viewing_context: [
        { id: 'binge_arc', label_ko: '주말 몰아보기', description_ko: '몰아보기' },
        { id: 'meal_companion', label_ko: '밥친구 1편', description_ko: '밥친구' },
      ],
      intensity: [{ id: 'high_focus', label_ko: '고몰입', description_ko: '집중' }],
    },
    taste_questions: [],
  };
}

function makeEp(
  num: number,
  opts: {
    specialId?: string | null;
    eraId?: string;
    airDate?: string;
    titleKo?: string;
    format?: string[];
    themes?: string[];
    viewingContext?: string[];
    status?: Episode['youtube']['availability_status'];
    specialPlaylistId?: string | null;
  } = {}
): Episode {
  const status = opts.status ?? 'full_available';
  const epId = `ic-s03-e${String(num).padStart(3, '0')}`;
  const isSegmented = status === 'segmented_only';
  const isUnavailable = status === 'unavailable_on_youtube';

  return {
    episode_id: epId,
    global_number: num + 53,
    era_id: opts.eraId ?? 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: num,
    air_date: opts.airDate ?? `2011-05-${String((num % 28) + 1).padStart(2, '0')}`,
    title_ko: opts.titleKo ?? `테스트 에피소드 ${num}`,
    title_en: `Test Episode ${num}`,
    ko_source: 'curated_ko',
    special_id: opts.specialId === undefined ? null : opts.specialId,
    synopsis_ko: `테스트 줄거리 ${num}`,
    synopsis_en: `Test synopsis ${num}`,
    filming_locations: ['서울'],
    cast_members: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하'],
    guests: [],
    runtime_min_est: 75,
    ontology: {
      format: opts.format ?? ['sitcom_skit'],
      themes: opts.themes ?? ['betrayal_mindgame'],
      members_focus: ['group_all'],
      mood: ['comfort_laugh'],
      viewing_context: opts.viewingContext ?? ['binge_arc'],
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
      canonical_tier: isUnavailable
        ? 'unavailable'
        : isSegmented
          ? 'original_segmented_playlist'
          : 'original_full_part',
      episode_playlist_id: isSegmented ? `PL_SEG_${num}` : null,
      special_playlist_id: opts.specialPlaylistId ?? null,
      parts: isUnavailable
        ? []
        : [
            {
              video_id: `vid_${num}_p1`,
              part_index: 1,
              title: `${opts.titleKo ?? `테스트 ${num}`} 1편`,
              channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
              channel_name: '올끌',
              duration_sec: 1200,
              tier: isSegmented ? 'original_segmented_playlist' : 'original_full_part',
              match_confidence: 0.99,
              match_reason: 'exact',
            },
          ],
      dedup_removed_count: 0,
    },
  };
}

function makeSpecial(id: string, titleKo: string, episodes: Episode[], overrides: Partial<Special> = {}): Special {
  return {
    special_id: id,
    title_ko: titleKo,
    summary_ko: `${titleKo} 요약`,
    era_id: episodes[0].era_id,
    episode_ids: episodes.map((e) => e.episode_id),
    episode_count: episodes.length,
    start_date: episodes[0].air_date,
    end_date: episodes[episodes.length - 1].air_date,
    ontology: episodes[0].ontology,
    playlist_id: null,
    availability_status: 'full_available',
    total_original_parts: episodes.reduce((s, e) => s + e.youtube.parts.length, 0),
    total_duration_sec: episodes.length * 1200,
    ...overrides,
  };
}

function buildTestDataset(): ArchiveDataset {
  const tail1 = makeEp(169, {
    specialId: 'sp-tail-chase',
    airDate: '2009-09-05',
    titleKo: '꼬리잡기 특집 (1)',
    format: ['chase'],
    viewingContext: ['binge_arc'],
  });
  const tail2 = makeEp(170, {
    specialId: 'sp-tail-chase',
    airDate: '2009-09-12',
    titleKo: '꼬리잡기 특집 (2)',
    format: ['chase'],
    viewingContext: ['binge_arc'],
  });
  const totoga = makeEp(410, {
    specialId: 'sp-totoga',
    eraId: 'era-5-10th-anniv',
    airDate: '2014-12-27',
    titleKo: '토요일 토요일은 가수다 (1)',
    format: ['music_festival'],
    specialPlaylistId: 'PL_TOTOGA',
  });
  const sitcom = makeEp(250, {
    airDate: '2011-05-21',
    titleKo: '무한상사 야유회',
    format: ['sitcom_skit'],
    viewingContext: ['binge_arc'],
  });
  const travel = makeEp(201, {
    airDate: '2010-06-05',
    titleKo: '알래스카 특집',
    format: ['travel_variety'],
    viewingContext: ['binge_arc'],
  });
  const mealChase = makeEp(277, {
    airDate: '2011-11-26',
    titleKo: 'TV 전쟁 (밥친구)',
    format: ['chase'],
    viewingContext: ['meal_companion'],
  });
  const talk = makeEp(305, {
    airDate: '2012-11-17',
    titleKo: '못친소 전야제 토크',
    format: ['talk_studio'],
    viewingContext: ['binge_arc'],
  });
  const historyDoc = makeEp(495, {
    eraId: 'era-5-10th-anniv',
    airDate: '2016-09-03',
    titleKo: '위대한 유산',
    format: ['music_festival'],
    themes: ['history_culture'],
    viewingContext: ['binge_arc'],
  });
  const partialEp = makeEp(280, {
    airDate: '2011-12-10',
    titleKo: '일부만 남은 회차',
    format: ['sitcom_skit'],
    viewingContext: ['meal_companion'],
    status: 'partial_available',
  });
  const segmentedEp = makeEp(333, {
    airDate: '2013-06-08',
    titleKo: '분할 완편 회차',
    format: ['sitcom_skit'],
    viewingContext: ['meal_companion'],
    status: 'segmented_only',
  });
  const unavailEp = makeEp(12, {
    airDate: '2006-07-22',
    titleKo: '미등록 회차',
    format: ['talk_studio'],
    viewingContext: ['meal_companion'],
    status: 'unavailable_on_youtube',
  });

  const spTail = makeSpecial('sp-tail-chase', '꼬리잡기 특집', [tail1, tail2]);
  const spTotoga = makeSpecial('sp-totoga', '토요일! 토요일은 가수다', [totoga], {
    playlist_id: 'PL_TOTOGA',
  });

  const episodes = [
    tail1,
    tail2,
    totoga,
    sitcom,
    travel,
    mealChase,
    talk,
    historyDoc,
    partialEp,
    segmentedEp,
    unavailEp,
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
        summary_ko: '전성기',
        core_cast: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하'],
      },
      {
        era_id: 'era-5-10th-anniv',
        name_ko: '10주년·대형 프로젝트기',
        short_label: '10주년 12~15',
        start_date: '2012-07-28',
        end_date: '2015-12-31',
        episode_count: 174,
        summary_ko: '대형 프로젝트',
        core_cast: ['유재석', '박명수', '정준하', '정형돈', '하하'],
      },
    ],
    ontology: buildTestOntology(),
    specials: [spTail, spTotoga],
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
        video_ids: ['vid_410_p1'],
        item_count: 1,
        total_duration_sec: 1200,
      },
    ],
    coverageReport: {
      generated_at: '2026-12-27T00:00:00Z',
      total_episodes: episodes.length,
      status_counts: {
        full_available: 8,
        partial_available: 1,
        segmented_only: 1,
        unavailable_on_youtube: 1,
      },
      tier_counts: {
        original_full_part: 9,
        original_single_full: 0,
        original_segmented_playlist: 1,
        edited_highlight: 0,
        edited_compilation: 0,
        unavailable: 1,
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

describe('dataLoader + tasteEngine (1-click mood presets)', () => {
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
    expect(getDatasetSync()?.episodes).toHaveLength(11);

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
      expect(loaded.episodes).toHaveLength(11);
      expect(getEpisodeById('ic-s03-e410')?.title_ko).toBe('토요일 토요일은 가수다 (1)');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('defines all 8 MOOD_PRESETS and matches candidates for every preset', () => {
    expect(MOOD_PRESETS.map((p) => p.id)).toEqual([
      'all',
      'chase',
      'music_festival',
      'sitcom_skit',
      'long_travel',
      'meal_companion',
      'talk_studio',
      'doc_empathy',
    ]);
    expect(MOOD_PRESETS.every((p) => p.label_ko.trim().length > 0)).toBe(true);

    const expectations: Record<string, string[]> = {
      all: [
        'sp-tail-chase',
        'ic-s03-e201',
        'ic-s03-e250',
        'ic-s03-e277',
        'ic-s03-e305',
        'ic-s03-e333',
        'ic-s03-e410',
        'ic-s03-e495',
      ],
      chase: ['sp-tail-chase', 'ic-s03-e277'],
      music_festival: ['ic-s03-e410', 'ic-s03-e495'],
      sitcom_skit: ['ic-s03-e250', 'ic-s03-e333'],
      long_travel: ['ic-s03-e201'],
      meal_companion: ['ic-s03-e277', 'ic-s03-e333'],
      talk_studio: ['ic-s03-e305'],
      doc_empathy: ['ic-s03-e495'],
    };

    for (const preset of MOOD_PRESETS) {
      const ids = getCandidatesForMood(dataset, preset.id).map((u) => u.id);
      expect(ids).toEqual(expectations[preset.id]);
    }

    expect(getCandidatesForMood(dataset, 'non_existent_preset')).toEqual([]);
  });

  it('meal_companion matches ontology.viewing_context rather than format', () => {
    const mealIds = getCandidatesForMood(dataset, 'meal_companion').map((u) => u.id);

    // ic-s03-e277 has format: ['chase'] and viewing_context: ['meal_companion'] -> MUST match
    expect(mealIds).toContain('ic-s03-e277');
    // ic-s03-e250 has format: ['sitcom_skit'] and viewing_context: ['binge_arc'] -> MUST NOT match
    expect(mealIds).not.toContain('ic-s03-e250');
  });

  it('getCandidatesForMood with onlyOriginalFull: true excludes partial_available and unavailable_on_youtube while keeping full_available and segmented_only', () => {
    expect(isOriginalFullStatus('full_available')).toBe(true);
    expect(isOriginalFullStatus('segmented_only')).toBe(true);
    expect(isOriginalFullStatus('partial_available')).toBe(false);
    expect(isOriginalFullStatus('unavailable_on_youtube')).toBe(false);

    const originalFullIds = getCandidatesForMood(dataset, 'all', { onlyOriginalFull: true }).map(
      (u) => u.id
    );
    expect(originalFullIds).toContain('sp-tail-chase'); // full_available
    expect(originalFullIds).toContain('ic-s03-e333'); // segmented_only
    expect(originalFullIds).not.toContain('ic-s03-e280'); // partial_available
    expect(originalFullIds).not.toContain('ic-s03-e012'); // unavailable_on_youtube

    const anyPlayableIds = getCandidatesForMood(dataset, 'all', { onlyOriginalFull: false }).map(
      (u) => u.id
    );
    expect(anyPlayableIds).toContain('ic-s03-e280'); // partial_available included when onlyOriginalFull is false
    expect(anyPlayableIds).not.toContain('ic-s03-e012'); // unavailable_on_youtube ALWAYS excluded

    // Multi-part special whose Part 1 is partial_available is also excluded when onlyOriginalFull is true
    const brokenEp1 = makeEp(501, { specialId: 'sp-broken-p1', status: 'partial_available' });
    const okEp2 = makeEp(502, { specialId: 'sp-broken-p1', status: 'full_available' });
    const brokenSp = makeSpecial('sp-broken-p1', '1화 부분 특집', [brokenEp1, okEp2]);
    const custom: ArchiveDataset = {
      ...dataset,
      episodes: [...dataset.episodes, brokenEp1, okEp2],
      specials: [...dataset.specials, brokenSp],
    };
    const customIds = getCandidatesForMood(custom, 'all', { onlyOriginalFull: true }).map((u) => u.id);
    expect(customIds).not.toContain('sp-broken-p1');
  });

  it('pickMoodRecommendations returns non-empty diverse MoodRecommendation items with unit attached', () => {
    const recs = pickMoodRecommendations(dataset, 'all', {
      limit: 6,
      onlyOriginalFull: true,
    });

    expect(recs).toHaveLength(6);
    expect(new Set(recs.map((r) => r.id)).size).toBe(6);

    for (const rec of recs) {
      expect(rec.unit).toBeDefined();
      expect(rec.unit.id).toBe(rec.id);
      expect(rec.entryEpisode).toBe(rec.unit.entryEpisode);
      expect(rec.orderedArc).toEqual(rec.unit.orderedArc);
      expect(rec.castMembers.length).toBeGreaterThan(0);
      expect(rec.yearLabel).toMatch(/^\d{4}/);
      expect(['full_available', 'segmented_only']).toContain(rec.availability_status);
    }

    // toMoodRecommendation populates unit faithfully
    const firstCandidate = getCandidatesForMood(dataset, 'chase')[0];
    const converted = toMoodRecommendation(firstCandidate, dataset);
    expect(converted.unit).toBe(firstCandidate);
    expect(converted.id).toBe(firstCandidate.id);

    // Edge cases: limit <= 0, NaN, or unmatched preset
    expect(pickMoodRecommendations(dataset, 'all', { limit: 0 })).toEqual([]);
    expect(pickMoodRecommendations(dataset, 'all', { limit: -3 })).toEqual([]);
    expect(pickMoodRecommendations(dataset, 'all', { limit: Number.NaN })).toEqual([]);
    expect(pickMoodRecommendations(dataset, 'unknown')).toEqual([]);
  });

  it('verifies all 8 MOOD_PRESETS pool integrity and diverse recommendations on real data/*.json', () => {
    const dataDir = path.resolve(__dirname, '../../../data');
    const realDataset: ArchiveDataset = {
      eras: JSON.parse(fs.readFileSync(path.join(dataDir, 'eras.json'), 'utf8')),
      ontology: JSON.parse(fs.readFileSync(path.join(dataDir, 'ontology.json'), 'utf8')),
      specials: JSON.parse(fs.readFileSync(path.join(dataDir, 'specials.json'), 'utf8')),
      episodes: JSON.parse(fs.readFileSync(path.join(dataDir, 'episodes.json'), 'utf8')),
      youtubeCatalog: JSON.parse(fs.readFileSync(path.join(dataDir, 'youtube_catalog.json'), 'utf8')),
      playlists: JSON.parse(fs.readFileSync(path.join(dataDir, 'playlists.json'), 'utf8')),
      coverageReport: JSON.parse(fs.readFileSync(path.join(dataDir, 'coverage_report.json'), 'utf8')),
    };
    setDatasetForTest(realDataset);

    expect(MOOD_PRESETS).toHaveLength(8);
    for (const preset of MOOD_PRESETS) {
      const originalCandidates = getCandidatesForMood(realDataset, preset.id, {
        onlyOriginalFull: true,
      });
      const anyPlayableCandidates = getCandidatesForMood(realDataset, preset.id, {
        onlyOriginalFull: false,
      });

      expect(originalCandidates.length, `Preset ${preset.id} original pool`).toBeGreaterThanOrEqual(6);
      expect(anyPlayableCandidates.length).toBeGreaterThanOrEqual(originalCandidates.length);
      expect(new Set(originalCandidates.map((u) => u.id)).size).toBe(originalCandidates.length);

      const recs = pickMoodRecommendations(realDataset, preset.id, {
        limit: 6,
        onlyOriginalFull: true,
      });
      expect(recs).toHaveLength(6);
      expect(new Set(recs.map((r) => r.id)).size).toBe(6);
    }
  });
});
