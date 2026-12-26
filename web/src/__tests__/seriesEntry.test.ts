import { createElement } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode, OntologyConfig, Special } from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import {
  buildOrderedSpecialArc,
  buildSeriesEntryUnits,
  getPartOrdinalInfo,
  resolveEpisodeSeriesEntry,
  resolveSpecialEntry,
} from '../lib/seriesEntry';
import { createEmptyWatchState, toggleEpisodeWatched, togglePartWatched } from '../lib/watchStore';
import {
  buildThumbnailCandidateList,
  getEpisodeThumbnailUrls,
  getPartThumbnailUrls,
  ThumbnailImage,
} from '../components/ThumbnailImage';
import LayoutShell from '../components/LayoutShell';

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
    taste_questions: [
      {
        question_id: 'q1_mood',
        step_order: 1,
        prompt_ko: '분위기?',
        multi_select: false,
        options: [
          {
            option_id: 'opt_chase',
            label_ko: '추격전',
            hint_ko: '긴장감',
            tag_weights: { chase: 5 },
          },
        ],
      },
    ],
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
    era_id: 'era-4-golden-6',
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
    cast_members: ['유재석', '박명수'],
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
      episode_playlist_id: null,
      special_playlist_id: null,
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

function makeDataset(episodes: Episode[], specials: Special[]): ArchiveDataset {
  return {
    eras: [
      {
        era_id: 'era-4-golden-6',
        name_ko: '6~7인 황금기',
        short_label: '4기 황금기',
        start_date: '2008-06-07',
        end_date: '2012-07-21',
        episode_count: episodes.length,
        summary_ko: '전성기',
        core_cast: ['유재석', '박명수'],
      },
    ],
    ontology: makeOntology(),
    specials,
    episodes,
    youtubeCatalog: [],
    playlists: [],
    coverageReport: {
      generated_at: '2026-12-26T00:00:00Z',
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

describe('seriesEntry & high-res ThumbnailImage engine', () => {
  afterEach(() => {
    cleanup();
    clearDatasetCache();
  });

  it('always resolves cold-start multi-part specials to Part 1 and surfaces resumeEpisode only after watching', () => {
    const ep1 = makeEp(101, { specialId: 'sp-arc', titleKo: '연작 (1)' });
    const ep2 = makeEp(102, { specialId: 'sp-arc', titleKo: '연작 (2)' });
    const ep3 = makeEp(103, { specialId: 'sp-arc', titleKo: '연작 (3)' });
    const special = makeSpecial('sp-arc', '연작 특집', [ep1, ep2, ep3]);
    const dataset = makeDataset([ep1, ep2, ep3], [special]);
    setDatasetForTest(dataset);

    // Cold start -> strictly Part 1, no resumeEpisode
    const empty = createEmptyWatchState();
    const cold = resolveSpecialEntry(special, [ep3, ep1, ep2], empty, dataset);
    expect(cold.orderedArc.map((e) => e.episode_id)).toEqual([
      'ic-s03-e101',
      'ic-s03-e102',
      'ic-s03-e103',
    ]);
    expect(cold.firstEpisode?.episode_id).toBe('ic-s03-e101');
    expect(cold.entryEpisode?.episode_id).toBe('ic-s03-e101');
    expect(cold.activeEpisode?.episode_id).toBe('ic-s03-e101');
    expect(cold.isColdStart).toBe(true);
    expect(cold.hasStarted).toBe(false);
    expect(cold.resumeEpisode).toBeUndefined();
    expect(cold.resumeOrdinal).toBeNull();

    // After Part 1 is watched -> activeEpisode & resumeEpisode point to Part 2, while entryEpisode stays Part 1
    const watchedEp1 = toggleEpisodeWatched(empty, ep1, true);
    const resumed = resolveEpisodeSeriesEntry(ep3, dataset, watchedEp1);
    expect(resumed).not.toBeNull();
    expect(resumed!.isColdStart).toBe(false);
    expect(resumed!.hasStarted).toBe(true);
    expect(resumed!.entryEpisode?.episode_id).toBe('ic-s03-e101');
    expect(resumed!.resumeEpisode?.episode_id).toBe('ic-s03-e102');
    expect(resumed!.resumeOrdinal).toBe(2);
    expect(resumed!.activeEpisode?.episode_id).toBe('ic-s03-e102');

    // When Part 1 is in_progress (part 1 checked) -> resumeEpisode is Part 1 (ordinal 1)
    const inProgEp1 = togglePartWatched(empty, ep1, 1, true);
    const inProg = resolveSpecialEntry(special, [ep1, ep2, ep3], inProgEp1, dataset);
    expect(inProg.hasStarted).toBe(true);
    expect(inProg.inProgressEpisode?.episode_id).toBe('ic-s03-e101');
    expect(inProg.resumeEpisode?.episode_id).toBe('ic-s03-e101');
    expect(inProg.resumeOrdinal).toBe(1);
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

    const resolved = resolveSpecialEntry(spHana, [ep269], createEmptyWatchState(), dataset);
    expect(resolved.entryEpisode?.episode_id).toBe('ic-s03-e268');
    expect(resolved.isMultiPart).toBe(true);
  });

  it('filters Home series-entry units so specials with unplayable Part 1 are excluded when requireEntryOriginalFull is true', () => {
    const badEp1 = makeEp(1, { specialId: 'sp-bad-entry', status: 'unavailable_on_youtube', titleKo: '1화 미등록' });
    const goodEp2 = makeEp(2, { specialId: 'sp-bad-entry', status: 'full_available', titleKo: '2화 완편' });
    const spBadEntry = makeSpecial('sp-bad-entry', '1화 미등록 특집', [badEp1, goodEp2], {
      availability_status: 'partial_available',
    });

    const okEp1 = makeEp(3, { specialId: 'sp-good-entry', status: 'full_available', titleKo: '좋은 1화' });
    const okEp2 = makeEp(4, { specialId: 'sp-good-entry', status: 'full_available', titleKo: '좋은 2화' });
    const spGoodEntry = makeSpecial('sp-good-entry', '좋은 특집', [okEp1, okEp2]);

    const dataset = makeDataset([badEp1, goodEp2, okEp1, okEp2], [spBadEntry, spGoodEntry]);
    const units = buildSeriesEntryUnits(dataset, createEmptyWatchState());

    expect(units.map((u) => u.id)).toEqual(['sp-good-entry']);
    expect(units[0].entryEpisode.episode_id).toBe('ic-s03-e003');
  });

  it('normalizes non-1-based raw part_index arrays into 1..N ordinals via getPartOrdinalInfo', () => {
    const ep = makeEp(200, { partIndices: [4, 5, 6] });
    expect(getPartOrdinalInfo(ep, 4)).toEqual({ ordinal: 1, total: 3, rawPartIndex: 4 });
    expect(getPartOrdinalInfo(ep, 5)).toEqual({ ordinal: 2, total: 3, rawPartIndex: 5 });
    expect(getPartOrdinalInfo(ep, 6)).toEqual({ ordinal: 3, total: 3, rawPartIndex: 6 });
  });

  it('builds a deduplicated high-res thumbnail cascade and derives maxresdefault when missing', () => {
    const ep = makeEp(123);
    const epUrls = getEpisodeThumbnailUrls(ep);
    expect(epUrls.thumbnailUrl).toBe('https://i.ytimg.com/vi/vid_123_p1/maxresdefault.jpg');
    expect(epUrls.hqThumbnailUrl).toBe('https://i.ytimg.com/vi/vid_123_p1/sddefault.jpg');

    const partUrls = getPartThumbnailUrls(ep.youtube.parts[0]);
    expect(partUrls.thumbnailUrl).toBe('https://i.ytimg.com/vi/vid_123_p1/maxresdefault.jpg');

    expect(
      buildThumbnailCandidateList(
        'https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg',
        'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg'
      )
    ).toEqual([
      'https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/sddefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg',
    ]);

    // Deduplicates when primary already equals sddefault.jpg
    expect(
      buildThumbnailCandidateList(
        'https://i.ytimg.com/vi/abc12345678/sddefault.jpg',
        'https://i.ytimg.com/vi/abc12345678/sddefault.jpg'
      )
    ).toEqual([
      'https://i.ytimg.com/vi/abc12345678/sddefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/mqdefault.jpg',
    ]);
  });

  it('rejects 120x90 stub thumbnails only when naturalWidth > 0, preserves jsdom naturalWidth === 0, and applies accurate 4:3 framing without scale-[1.34]', () => {
    const { container } = render(
      createElement(ThumbnailImage, {
        thumbnailUrl: 'https://i.ytimg.com/vi/testvid1234/maxresdefault.jpg',
        alt: '테스트 썸네일',
        placeholderTitle: '무한상사',
        formatId: 'sitcom_skit',
        eraId: 'era-4-golden-6',
      })
    );

    const img1 = container.querySelector('img') as HTMLImageElement;
    expect(img1.src).toContain('/maxresdefault.jpg');

    // Simulate jsdom default naturalWidth === 0 -> must NOT false-positive advance
    Object.defineProperty(img1, 'naturalWidth', { value: 0, configurable: true });
    Object.defineProperty(img1, 'naturalHeight', { value: 0, configurable: true });
    fireEvent.load(img1);
    expect((container.querySelector('img') as HTMLImageElement).src).toContain('/maxresdefault.jpg');

    // Simulate YouTube 120x90 placeholder stub -> advances to sddefault.jpg
    Object.defineProperty(img1, 'naturalWidth', { value: 120, configurable: true });
    Object.defineProperty(img1, 'naturalHeight', { value: 90, configurable: true });
    fireEvent.load(img1);

    const img2 = container.querySelector('img') as HTMLImageElement;
    expect(img2.src).toContain('/sddefault.jpg');

    // Simulate valid 4:3 sddefault (640x480) -> stays on sddefault with subtle scale-[1.03], NEVER scale-[1.34]
    Object.defineProperty(img2, 'naturalWidth', { value: 640, configurable: true });
    Object.defineProperty(img2, 'naturalHeight', { value: 480, configurable: true });
    fireEvent.load(img2);
    expect(img2.className).toContain('scale-[1.03]');
    expect(img2.className).not.toContain('scale-[1.34]');

    // Exhaust cascade -> renders MudoArchivalCover with 0 broken <img> elements
    fireEvent.error(img2); // -> hqdefault
    fireEvent.error(container.querySelector('img')!); // -> mqdefault
    fireEvent.error(container.querySelector('img')!); // -> MudoArchivalCover
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.textContent).toContain('무한상사');
  });

  it('uses scale-[1.22] for 4:3 images inside fillContainer split tiles and renders MudoEmblem in LayoutShell', () => {
    const { container } = render(
      createElement(ThumbnailImage, {
        thumbnailUrl: 'https://i.ytimg.com/vi/splitvid123/sddefault.jpg',
        alt: '분할 타일',
        fillContainer: true,
        compact: true,
      })
    );
    const img = container.querySelector('img') as HTMLImageElement;
    Object.defineProperty(img, 'naturalWidth', { value: 640, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 480, configurable: true });
    fireEvent.load(img);
    expect(img.className).toContain('scale-[1.22]');
    expect(img.className).not.toContain('scale-[1.34]');

    cleanup();
    const shell = render(
      createElement(
        LayoutShell,
        {
          activeTab: 'home',
          onTabChange: vi.fn(),
          urlMode: 'https',
          onOpenYouTubeGuide: vi.fn(),
          watchedCount: 10,
          totalCount: 616,
          bookmarkedCount: 3,
          children: createElement('div', null, 'content'),
        }
      )
    );
    const logoImg = shell.container.querySelector('img[src*="mudo-logo.png"]');
    expect(logoImg).not.toBeNull();
  });
});
