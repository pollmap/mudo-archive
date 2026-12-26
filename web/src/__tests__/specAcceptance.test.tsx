import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ArchiveDataset,
  Episode,
  OntologyConfig,
  PlaylistEntry,
  Special,
  YouTubeLinkPlan,
} from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import { createEmptyWatchState, toggleBookmark, toggleEpisodeWatched, togglePartWatched } from '../lib/watchStore';
import { buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import DetailDrawer from '../components/DetailDrawer';
import EpisodeCard from '../components/EpisodeCard';
import OntologyExplorer, { DEFAULT_EXPLORE_FILTERS } from '../components/OntologyExplorer';
import QuickLaunchCard from '../components/QuickLaunchCard';
import TastePicker from '../components/TastePicker';
import WatchProgressView from '../components/WatchProgressView';
import YouTubeGuideModal from '../components/YouTubeGuideModal';

function makeOntology(): OntologyConfig {
  return {
    axes: {
      format: [
        { id: 'chase', label_ko: '추격전', description_ko: '추격전' },
        { id: 'music_festival', label_ko: '가요제', description_ko: '가요제' },
      ],
      themes: [{ id: 'betrayal_mindgame', label_ko: '배신·심리전', description_ko: '심리전' }],
      members_focus: [{ id: 'group_all', label_ko: '단체', description_ko: '전 멤버' }],
      mood: [{ id: 'high_tension', label_ko: '고긴장', description_ko: '도파민' }],
      viewing_context: [{ id: 'binge_arc', label_ko: '몰아보기', description_ko: '정주행' }],
      intensity: [{ id: 'high_focus', label_ko: '고몰입', description_ko: '집중' }],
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
            label_ko: '추격전',
            hint_ko: '긴장감',
            tag_weights: { chase: 5, high_tension: 4 },
          },
        ],
      },
    ],
  };
}

function makeEp(
  num: number,
  opts: {
    eraId?: string;
    airDate?: string;
    specialId?: string | null;
    status?: Episode['youtube']['availability_status'];
    partsCount?: number;
    titleKo?: string;
    titleEn?: string;
    cast?: string[];
    locations?: string[];
    withThumbs?: boolean;
  } = {}
): Episode {
  const epId = `ic-s03-e${String(num).padStart(3, '0')}`;
  const status = opts.status ?? 'full_available';
  const partsCount = status === 'unavailable_on_youtube' ? 0 : (opts.partsCount ?? 2);
  const tier =
    status === 'segmented_only' ? 'original_segmented_playlist' : 'original_full_part';

  const parts = Array.from({ length: partsCount }, (_, idx) => {
    const vid = `vid_${num}_p${idx + 1}`.padEnd(11, 'x').slice(0, 11);
    return {
      video_id: vid,
      part_index: idx + 1,
      special_playlist_index: idx + 1,
      title: `${opts.titleKo ?? `테스트 ${num}`} ${idx + 1}편`,
      channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
      channel_name: status === 'segmented_only' ? 'MBCentertainment' : '올끌',
      duration_sec: 900,
      tier: tier as Episode['youtube']['parts'][number]['tier'],
      match_confidence: 0.99,
      match_reason: 'exact',
      thumbnail_url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
      hq_thumbnail_url: `https://i.ytimg.com/vi/${vid}/sddefault.jpg`,
    };
  });

  const withThumbs = opts.withThumbs ?? parts.length > 0;
  return {
    episode_id: epId,
    global_number: num,
    era_id: opts.eraId ?? 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: num,
    air_date: opts.airDate ?? `2010-01-${String((num % 28) + 1).padStart(2, '0')}`,
    title_ko: opts.titleKo ?? `테스트 에피소드 ${num}`,
    title_en: opts.titleEn ?? `Test Episode ${num}`,
    ko_source: 'curated_ko',
    special_id: opts.specialId === undefined ? null : opts.specialId,
    synopsis_ko: `테스트 줄거리 ${num}`,
    synopsis_en: `Test synopsis ${num}`,
    filming_locations: opts.locations ?? ['여의도 MBC'],
    cast_members: opts.cast ?? ['유재석', '박명수'],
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
    thumbnail_url: withThumbs && parts[0] ? `https://i.ytimg.com/vi/${parts[0].video_id}/maxresdefault.jpg` : null,
    hq_thumbnail_url: withThumbs && parts[0] ? `https://i.ytimg.com/vi/${parts[0].video_id}/sddefault.jpg` : null,
    youtube: {
      availability_status: status,
      canonical_tier:
        status === 'unavailable_on_youtube'
          ? 'unavailable'
          : status === 'segmented_only'
            ? 'original_segmented_playlist'
            : 'original_full_part',
      episode_playlist_id: status === 'segmented_only' ? `PL_SEG_${num}` : null,
      special_playlist_id: null,
      parts,
      dedup_removed_count: 0,
    },
  } as Episode;
}

function makeSpecial(
  id: string,
  titleKo: string,
  episodes: Episode[],
  opts: {
    startDate?: string;
    endDate?: string;
    status?: Special['availability_status'];
    playlistId?: string | null;
    previewThumbs?: string[];
  } = {}
): Special {
  const previewThumbs =
    opts.previewThumbs ??
    episodes
      .flatMap((ep) => (ep.youtube.parts[0] ? [`https://i.ytimg.com/vi/${ep.youtube.parts[0].video_id}/maxresdefault.jpg`] : []))
      .slice(0, 4);
  const previewHqThumbs = previewThumbs.map((u) => u.replace('/maxresdefault.jpg', '/sddefault.jpg'));

  return {
    special_id: id,
    title_ko: titleKo,
    summary_ko: `${titleKo} 요약`,
    era_id: episodes[0]?.era_id ?? 'era-4-golden-6',
    episode_ids: episodes.map((e) => e.episode_id),
    episode_count: episodes.length,
    start_date: opts.startDate ?? episodes[0]?.air_date ?? '2010-01-01',
    end_date: opts.endDate ?? episodes[episodes.length - 1]?.air_date ?? '2010-01-08',
    ontology: episodes[0].ontology,
    playlist_id: opts.playlistId ?? null,
    availability_status: opts.status ?? 'full_available',
    total_original_parts: episodes.reduce((s, e) => s + e.youtube.parts.length, 0),
    total_duration_sec: episodes.length * 1800,
    thumbnail_url: previewThumbs[0] ?? null,
    preview_thumbnails: previewThumbs,
    preview_hq_thumbnails: previewHqThumbs,
  } as Special;
}

describe('M2 SPEC acceptance & regression suite', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    clearDatasetCache();
  });

  it('renders EpisodeCard thumbnail with maxresdefault -> sddefault -> hqdefault -> mqdefault -> archival cover cascade and 0 broken imgs', () => {
    const ep = makeEp(123, { titleKo: 'PD 특공대 (1)' });
    const { container, rerender } = render(
      <EpisodeCard
        episode={ep}
        watchStatus="unwatched"
        isBookmarked={false}
        urlMode="https"
        tagLabelMap={new Map()}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
      />
    );

    const img = container.querySelector('img') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img!.src).toContain('/maxresdefault.jpg');
    expect(img!.getAttribute('loading')).toBe('lazy');

    // 1st error -> falls back to sddefault.jpg
    fireEvent.error(img!);
    const imgAfterFirstErr = container.querySelector('img') as HTMLImageElement | null;
    expect(imgAfterFirstErr).not.toBeNull();
    expect(imgAfterFirstErr!.src).toContain('/sddefault.jpg');

    // 2nd error -> falls back to hqdefault.jpg
    fireEvent.error(imgAfterFirstErr!);
    const imgAfterSecondErr = container.querySelector('img') as HTMLImageElement | null;
    expect(imgAfterSecondErr).not.toBeNull();
    expect(imgAfterSecondErr!.src).toContain('/hqdefault.jpg');

    // 3rd error -> falls back to mqdefault.jpg
    fireEvent.error(imgAfterSecondErr!);
    const imgAfterThirdErr = container.querySelector('img') as HTMLImageElement | null;
    expect(imgAfterThirdErr).not.toBeNull();
    expect(imgAfterThirdErr!.src).toContain('/mqdefault.jpg');

    // 4th error -> falls back to MudoArchivalCover with 0 broken <img> left in DOM
    fireEvent.error(imgAfterThirdErr!);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.textContent).toContain('PD 특공대 (1)');

    // Null thumbnail renders MudoArchivalCover directly with 0 <img> elements
    const noThumbEp = makeEp(124, { status: 'unavailable_on_youtube', withThumbs: false, titleKo: '미등록 회차' });
    rerender(
      <EpisodeCard
        episode={noThumbEp}
        watchStatus="unwatched"
        isBookmarked={false}
        urlMode="https"
        tagLabelMap={new Map()}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
      />
    );
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.textContent).toContain('미등록 회차');
  });

  it('renders SpecialThumbnailCollage 0/1/2/3/4 tile layouts, extended search, sort, and segmented_only filter', () => {
    const ep0 = makeEp(1, { status: 'unavailable_on_youtube', withThumbs: false, titleKo: '미등록 단편', eraId: 'era-1-reckless', airDate: '2005-05-07' });
    const ep1 = makeEp(2, { status: 'segmented_only', titleKo: '분할 단편', titleEn: 'Segmented Single', cast: ['전진'], locations: ['부산광역시'], airDate: '2008-08-09' });
    const ep2a = makeEp(3, { titleKo: '2화 연작 (1)', airDate: '2011-01-01' });
    const ep2b = makeEp(4, { titleKo: '2화 연작 (2)', airDate: '2011-01-08' });
    const ep3a = makeEp(5, { titleKo: '3화 연작 (1)', airDate: '2012-01-01' });
    const ep3b = makeEp(6, { titleKo: '3화 연작 (2)', airDate: '2012-01-08' });
    const ep3c = makeEp(7, { titleKo: '3화 연작 (3)', airDate: '2012-01-15' });
    const ep4a = makeEp(8, { titleKo: '4화 연작 (1)', airDate: '2013-01-01' });
    const ep4b = makeEp(9, { titleKo: '4화 연작 (2)', airDate: '2013-01-08' });
    const ep4c = makeEp(10, { titleKo: '4화 연작 (3)', airDate: '2013-01-15' });
    const ep4d = makeEp(11, { titleKo: '4화 연작 (4)', airDate: '2013-01-22' });
    const epPartial = makeEp(12, { status: 'partial_available', partsCount: 1, titleKo: '부분 업로드 회차', airDate: '2014-01-01' });

    const sp0 = makeSpecial('sp-0', '무영상 특집', [ep0], { status: 'unavailable_on_youtube', previewThumbs: [] });
    const sp1 = makeSpecial('sp-1', '단편 분할 특집', [ep1], { status: 'segmented_only' });
    const sp2 = makeSpecial('sp-2', '2화 특집', [ep2a, ep2b]);
    const sp3 = makeSpecial('sp-3', '3화 특집', [ep3a, ep3b, ep3c]);
    const sp4 = makeSpecial('sp-4', '4화 특집', [ep4a, ep4b, ep4c, ep4d]);
    const spPartial = makeSpecial('sp-partial', '부분 특집', [epPartial], { status: 'partial_available' });

    const allEps = [ep0, ep1, ep2a, ep2b, ep3a, ep3b, ep3c, ep4a, ep4b, ep4c, ep4d, epPartial];
    const allSpecials = [sp0, sp1, sp2, sp3, sp4, spPartial];

    const dataset: ArchiveDataset = {
      eras: [
        {
          era_id: 'era-1-reckless',
          name_ko: '무모한 도전',
          short_label: '무모한 도전',
          start_date: '2005-04-23',
          end_date: '2005-10-22',
          episode_count: 1,
          summary_ko: '초창기',
          core_cast: ['유재석'],
        },
        {
          era_id: 'era-4-golden-6',
          name_ko: '황금기',
          short_label: '황금기',
          start_date: '2008-06-07',
          end_date: '2012-07-21',
          episode_count: 11,
          summary_ko: '전성기',
          core_cast: ['유재석', '박명수'],
        },
      ],
      ontology: makeOntology(),
      specials: allSpecials,
      episodes: allEps,
      youtubeCatalog: [],
      playlists: [],
      coverageReport: {
        generated_at: '2026-12-26T00:00:00Z',
        total_episodes: allEps.length,
        status_counts: {
          full_available: 9,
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
        total_youtube_videos_scanned: 20,
        unique_catalog_videos: 20,
        dedup_removed_total: 0,
        excluded_edited_count: 0,
        excluded_live_or_invalid_count: 0,
        unmatched_episode_ids: ['ic-s03-e001'],
        ko_source_counts: { youtube_official: 0, kowiki: 0, curated_ko: allEps.length, enwiki_localized: 0 },
      },
    };
    setDatasetForTest(dataset);

    let filters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials' as const };
    const { rerender } = render(
      <OntologyExplorer
        dataset={dataset}
        watchState={createEmptyWatchState()}
        urlMode="https"
        filters={filters}
        onFiltersChange={(next) => {
          filters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    // 0/1/2/3/4 tile counts on special cards
    expect(screen.getByTestId('special-card-sp-0').querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByTestId('special-card-sp-1').querySelectorAll('img')).toHaveLength(1);
    expect(screen.getByTestId('special-card-sp-2').querySelectorAll('img')).toHaveLength(2);
    expect(screen.getByTestId('special-card-sp-3').querySelectorAll('img')).toHaveLength(3);
    expect(screen.getByTestId('special-card-sp-4').querySelectorAll('img')).toHaveLength(4);

    // Fallback chain on collage tile img: maxresdefault -> sddefault -> hqdefault -> mqdefault -> removed
    const sp1Img = screen.getByTestId('special-card-sp-1').querySelector('img')!;
    expect(sp1Img.src).toContain('/maxresdefault.jpg');
    fireEvent.error(sp1Img);
    expect(screen.getByTestId('special-card-sp-1').querySelector('img')!.src).toContain('/sddefault.jpg');
    fireEvent.error(screen.getByTestId('special-card-sp-1').querySelector('img')!);
    expect(screen.getByTestId('special-card-sp-1').querySelector('img')!.src).toContain('/hqdefault.jpg');
    fireEvent.error(screen.getByTestId('special-card-sp-1').querySelector('img')!);
    expect(screen.getByTestId('special-card-sp-1').querySelector('img')!.src).toContain('/mqdefault.jpg');
    fireEvent.error(screen.getByTestId('special-card-sp-1').querySelector('img')!);
    expect(screen.getByTestId('special-card-sp-1').querySelectorAll('img')).toHaveLength(0);

    // Specials filter: "연작 특집" (2화+) hides 1-episode specials
    const seriesBtn = screen.getByRole('button', { name: /연작\s*특집/i });
    fireEvent.click(seriesBtn);
    expect(screen.queryByTestId('special-card-sp-0')).toBeNull();
    expect(screen.queryByTestId('special-card-sp-1')).toBeNull();
    expect(screen.getByTestId('special-card-sp-2')).toBeDefined();

    // Specials filter: "단편" (1화) shows 1-episode specials and hides 2+ episode specials
    const singleBtn = screen.getByRole('button', { name: /단편/i });
    fireEvent.click(singleBtn);
    expect(screen.getByTestId('special-card-sp-1')).toBeDefined();
    expect(screen.queryByTestId('special-card-sp-2')).toBeNull();

    // Reset back to "전체"
    fireEvent.click(screen.getByRole('button', { name: /^전체/i }));

    // Specials Sort ("최신순" / "화수순" / "방영순")
    const sortSelect = screen
      .queryAllByRole('combobox')
      .find((el) =>
        Array.from((el as HTMLSelectElement).options).some((o) => /최신순|화수순/.test(o.text))
      ) as HTMLSelectElement | undefined;
    if (sortSelect) {
      const newestOpt = Array.from(sortSelect.options).find((o) => /최신순/.test(o.text));
      const countOpt = Array.from(sortSelect.options).find((o) => /화수순/.test(o.text));
      if (newestOpt) {
        fireEvent.change(sortSelect, { target: { value: newestOpt.value } });
        const cards = screen.getAllByTestId(/^special-card-/);
        expect(cards[0].getAttribute('data-testid')).toBe('special-card-sp-partial');
      }
      if (countOpt) {
        fireEvent.change(sortSelect, { target: { value: countOpt.value } });
        const cards = screen.getAllByTestId(/^special-card-/);
        expect(cards[0].getAttribute('data-testid')).toBe('special-card-sp-4');
      }
    } else {
      const newestBtn = screen.getByRole('button', { name: /최신순/i });
      fireEvent.click(newestBtn);
      expect(screen.getAllByTestId(/^special-card-/)[0].getAttribute('data-testid')).toBe(
        'special-card-sp-partial'
      );
      const countBtn = screen.getByRole('button', { name: /화수순/i });
      fireEvent.click(countBtn);
      expect(screen.getAllByTestId(/^special-card-/)[0].getAttribute('data-testid')).toBe(
        'special-card-sp-4'
      );
    }

    // Extended search on Specials: title_en / cast_members / filming_locations
    for (const q of ['Segmented Single', '전진', '부산광역시']) {
      filters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', query: q };
      rerender(
        <OntologyExplorer
          dataset={dataset}
          watchState={createEmptyWatchState()}
          urlMode="https"
          filters={filters}
          onFiltersChange={(next) => {
            filters = next;
          }}
          onOpenDetail={vi.fn()}
          onToggleWatched={vi.fn()}
          onToggleBookmark={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      expect(screen.getByTestId('special-card-sp-1')).toBeDefined();
      expect(screen.queryByTestId('special-card-sp-2')).toBeNull();
    }

    // "원본 완편만" includes BOTH full_available AND segmented_only in Specials & Episodes
    filters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', onlyFullAvailable: true };
    rerender(
      <OntologyExplorer
        dataset={dataset}
        watchState={createEmptyWatchState()}
        urlMode="https"
        filters={filters}
        onFiltersChange={(next) => {
          filters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('special-card-sp-1')).toBeDefined(); // segmented_only included!
    expect(screen.getByTestId('special-card-sp-2')).toBeDefined(); // full_available included!
    expect(screen.queryByTestId('special-card-sp-partial')).toBeNull(); // partial excluded!
    expect(screen.queryByTestId('special-card-sp-0')).toBeNull(); // unavailable excluded!

    filters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'episodes', onlyFullAvailable: true };
    rerender(
      <OntologyExplorer
        dataset={dataset}
        watchState={createEmptyWatchState()}
        urlMode="https"
        filters={filters}
        onFiltersChange={(next) => {
          filters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId(`episode-card-${ep1.episode_id}`)).toBeDefined(); // segmented_only!
    expect(screen.queryByTestId(`episode-card-${epPartial.episode_id}`)).toBeNull();
    expect(screen.queryByTestId(`episode-card-${ep0.episode_id}`)).toBeNull();
  });

  it('persists YouTubeGuideModal checkedBatches in mudo_archive_batches_v1 scoped by queue signature', () => {
    const epsA = Array.from({ length: 30 }, (_, i) => makeEp(i + 1));
    const epsB = Array.from({ length: 30 }, (_, i) => makeEp(i + 100));
    const planA: YouTubeLinkPlan = buildEpisodeQueuePlan(epsA, { labelPrefix: '큐A' });
    const planB: YouTubeLinkPlan = buildEpisodeQueuePlan(epsB, { labelPrefix: '큐B' });

    const { rerender } = render(
      <YouTubeGuideModal
        isOpen={true}
        onClose={vi.fn()}
        urlMode="https"
        onUrlModeChange={vi.fn()}
        activePlan={planA}
        activePlanTitle="큐 A"
        initialView="queue"
      />
    );

    const checkBtnA = screen.getByTestId('batch-check-btn-1');
    expect(checkBtnA.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(checkBtnA);
    expect(screen.getByTestId('batch-check-btn-1').getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('mudo_archive_batches_v1')).not.toBeNull();

    // Close and reopen Queue A -> batch 1 stays checked
    rerender(
      <YouTubeGuideModal
        isOpen={false}
        onClose={vi.fn()}
        urlMode="https"
        onUrlModeChange={vi.fn()}
        activePlan={planA}
        activePlanTitle="큐 A"
        initialView="queue"
      />
    );
    rerender(
      <YouTubeGuideModal
        isOpen={true}
        onClose={vi.fn()}
        urlMode="https"
        onUrlModeChange={vi.fn()}
        activePlan={planA}
        activePlanTitle="큐 A"
        initialView="queue"
      />
    );
    expect(screen.getByTestId('batch-check-btn-1').getAttribute('aria-pressed')).toBe('true');

    // Open Queue B (different queue signature) -> batch 1 MUST NOT be checked
    rerender(
      <YouTubeGuideModal
        isOpen={true}
        onClose={vi.fn()}
        urlMode="https"
        onUrlModeChange={vi.fn()}
        activePlan={planB}
        activePlanTitle="큐 B"
        initialView="queue"
      />
    );
    expect(screen.getByTestId('batch-check-btn-1').getAttribute('aria-pressed')).toBe('false');
  });

  it('skips watched parts in TastePicker & QuickLaunchCard and jumps non-adjacently on "다른 화"', () => {
    const episodes = Array.from({ length: 80 }, (_, idx) =>
      makeEp(idx + 1, {
        eraId: idx < 40 ? 'era-1-reckless' : 'era-4-golden-6',
        titleKo: `다중시대 에피소드 ${idx + 1}`,
      })
    );
    const firstEp = episodes[0];
    const sp = makeSpecial('sp-multi-skip', '스킵 테스트 특집', [firstEp, episodes[1]], {
      playlistId: 'PL_MULTI_SKIP',
    });

    const dataset: ArchiveDataset = {
      eras: [
        {
          era_id: 'era-1-reckless',
          name_ko: '무모한 도전',
          short_label: '1기',
          start_date: '2005-04-23',
          end_date: '2005-10-22',
          episode_count: 40,
          summary_ko: '초창기',
          core_cast: ['유재석'],
        },
        {
          era_id: 'era-4-golden-6',
          name_ko: '황금기',
          short_label: '황금기',
          start_date: '2008-06-07',
          end_date: '2012-07-21',
          episode_count: 40,
          summary_ko: '전성기',
          core_cast: ['유재석'],
        },
      ],
      ontology: makeOntology(),
      specials: [sp],
      episodes,
      youtubeCatalog: [],
      playlists: [],
      coverageReport: {
        generated_at: '2026-12-26T00:00:00Z',
        total_episodes: episodes.length,
        status_counts: { full_available: episodes.length, partial_available: 0, segmented_only: 0, unavailable_on_youtube: 0 },
        tier_counts: {
          original_full_part: episodes.length,
          original_single_full: 0,
          original_segmented_playlist: 0,
          edited_highlight: 0,
          edited_compilation: 0,
          unavailable: 0,
        },
        total_youtube_videos_scanned: episodes.length * 2,
        unique_catalog_videos: episodes.length * 2,
        dedup_removed_total: 0,
        excluded_edited_count: 0,
        excluded_live_or_invalid_count: 0,
        unmatched_episode_ids: [],
        ko_source_counts: { youtube_official: 0, kowiki: 0, curated_ko: episodes.length, enwiki_localized: 0 },
      },
    };
    setDatasetForTest(dataset);

    // Mark part 1 of firstEp watched (in_progress) and bookmark it
    let watchState = createEmptyWatchState();
    watchState = togglePartWatched(watchState, firstEp, 1, true, '2026-12-26T10:00:00Z');
    watchState = toggleBookmark(watchState, firstEp.episode_id, true);

    const openQueueSpy = vi.fn();
    const { container } = render(
      <QuickLaunchCard
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={openQueueSpy}
        onOpenYouTubeGuide={vi.fn()}
        onGoExploreSpecials={vi.fn()}
        onGoExploreBeginner={vi.fn()}
        onGoTaste={vi.fn()}
      />
    );

    // Home renders thumbnails on today card & continue watching
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(1);

    // "다른 화" jumps by stride (NOT +1 adjacent global_number)
    const initialCardText = screen.getByTestId('today-mudo-card').textContent ?? '';
    const m1 = initialCardText.match(/통산\s*(\d+)화/);
    expect(m1).not.toBeNull();
    const firstNum = Number(m1![1]);

    fireEvent.click(screen.getByTestId('refresh-today-pick-btn'));
    const nextCardText = screen.getByTestId('today-mudo-card').textContent ?? '';
    const m2 = nextCardText.match(/통산\s*(\d+)화/);
    expect(m2).not.toBeNull();
    const secondNum = Number(m2![1]);
    expect(Math.abs(secondNum - firstNum)).toBeGreaterThan(1);

    // "안 본 화 큐" skips watched part 1 of in_progress episode
    fireEvent.click(screen.getByTestId('quick-action-unwatched-queue'));
    expect(openQueueSpy).toHaveBeenCalled();
    const passedPlan = openQueueSpy.mock.calls[0][0] as YouTubeLinkPlan;
    expect(passedPlan.exportBundle.videoIds).not.toContain(firstEp.youtube.parts[0].video_id);
    expect(passedPlan.exportBundle.videoIds).toContain(firstEp.youtube.parts[1].video_id);

    // TastePicker also skips watched part 1 via skipPartKeys and renders thumbnail
    cleanup();
    const { container: tasteContainer } = render(
      <TastePicker
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('taste-option-opt_chase'));
    fireEvent.click(screen.getByTestId('taste-submit-btn'));

    const recCard = screen.getByTestId('taste-rec-card-1');
    expect(recCard.querySelectorAll('img').length).toBeGreaterThanOrEqual(1);
    const launchAnchor = within(recCard).getByTestId('taste-rec-launch-1') as HTMLAnchorElement;
    expect(launchAnchor.href).not.toContain(firstEp.youtube.parts[0].video_id);
    expect(launchAnchor.href).toContain(firstEp.youtube.parts[1].video_id);
    expect(tasteContainer.querySelectorAll('img').length).toBeGreaterThanOrEqual(1);
  });

  it('renders DetailDrawer hero/part thumbnails, reverse-order playlist fallback, and WatchProgressView thumbnails', () => {
    const ep1 = makeEp(1, { specialId: 'sp-reverse-test', titleKo: '무모한 도전 1화' });
    const ep2 = makeEp(2, { specialId: 'sp-reverse-test', titleKo: '무모한 도전 2화' });
    const sp = makeSpecial('sp-reverse-test', '무모한 도전 특집', [ep1, ep2], {
      playlistId: 'PL_REVERSE_TEST',
    });
    const pl: PlaylistEntry = {
      playlist_id: 'PL_REVERSE_TEST',
      title: '무모한 도전 역순 목록',
      channel_id: 'UCG5bAssl2H0wjLG4BEv5ScQ',
      channel_name: '옛드',
      kind: 'curated_official_special',
      verified_official_only: true,
      special_id: 'sp-reverse-test',
      episode_id: null,
      video_ids: [ep2.youtube.parts[0].video_id, ep1.youtube.parts[0].video_id],
      item_count: 2,
      total_duration_sec: 1800,
      is_reverse_order: true,
    } as PlaylistEntry;

    const dataset: ArchiveDataset = {
      eras: [
        {
          era_id: 'era-4-golden-6',
          name_ko: '황금기',
          short_label: '황금기',
          start_date: '2008-06-07',
          end_date: '2012-07-21',
          episode_count: 2,
          summary_ko: '전성기',
          core_cast: ['유재석'],
        },
      ],
      ontology: makeOntology(),
      specials: [sp],
      episodes: [ep1, ep2],
      youtubeCatalog: [],
      playlists: [pl],
      coverageReport: {
        generated_at: '2026-12-26T00:00:00Z',
        total_episodes: 2,
        status_counts: { full_available: 2, partial_available: 0, segmented_only: 0, unavailable_on_youtube: 0 },
        tier_counts: {
          original_full_part: 2,
          original_single_full: 0,
          original_segmented_playlist: 0,
          edited_highlight: 0,
          edited_compilation: 0,
          unavailable: 0,
        },
        total_youtube_videos_scanned: 4,
        unique_catalog_videos: 4,
        dedup_removed_total: 0,
        excluded_edited_count: 0,
        excluded_live_or_invalid_count: 0,
        unmatched_episode_ids: [],
        ko_source_counts: { youtube_official: 0, kowiki: 0, curated_ko: 2, enwiki_localized: 0 },
      },
    };
    setDatasetForTest(dataset);

    let watchState = createEmptyWatchState();
    watchState = togglePartWatched(watchState, ep1, 1, true, '2026-12-26T10:00:00Z');
    watchState = toggleBookmark(watchState, ep1.episode_id, true);

    const { container: drawerContainer } = render(
      <DetailDrawer
        episode={ep1}
        era={dataset.eras[0]}
        special={sp}
        specialEpisodes={[ep1, ep2]}
        relatedSpecials={[]}
        ontology={dataset.ontology}
        watchState={watchState}
        urlMode="https"
        onClose={vi.fn()}
        onSelectEpisode={vi.fn()}
        onSelectSpecial={vi.fn()}
        onToggleWatched={vi.fn()}
        onTogglePartWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onSelectOntologyTag={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    // Hero thumbnail + 2 part thumbnails -> at least 3 <img> elements
    expect(drawerContainer.querySelectorAll('img').length).toBeGreaterThanOrEqual(3);

    // Reverse-order playlist warning + chronological watch_videos fallback link
    const drawerText = screen.getByTestId('detail-drawer').textContent ?? '';
    expect(drawerText).toMatch(/역순|정순/);
    const anchors = Array.from(drawerContainer.querySelectorAll('a'));
    expect(anchors.some((a) => a.href.includes('https://www.youtube.com/watch_videos?video_ids='))).toBe(true);

    // WatchProgressView renders thumbnails on bookmarked & recent history items
    cleanup();
    const { container: progressContainer } = render(
      <WatchProgressView
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onToggleBookmark={vi.fn()}
        onImportWatchState={vi.fn()}
        onResetWatchState={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(progressContainer.querySelectorAll('img').length).toBeGreaterThanOrEqual(2);
  });

  it('enforces M3 Part 1 cold-start, normalized part ordinals, single reverse-order CTA, TastePicker dual actions, and M3 visualizations', () => {
    const ep1 = makeEp(201, { specialId: 'sp-arc-m3', titleKo: '연작 특집 (1)', airDate: '2011-05-07' });
    const ep2 = makeEp(202, { specialId: 'sp-arc-m3', titleKo: '연작 특집 (2)', airDate: '2011-05-14' });
    // ep3 has raw part_index [4, 5, 6] to verify ordinal normalization (1..3, never 4/3편)
    const ep3 = makeEp(203, { specialId: 'sp-arc-m3', titleKo: '연작 특집 (3)', airDate: '2011-05-21', partsCount: 3 });
    ep3.youtube.parts = ep3.youtube.parts.map((p, i) => ({
      ...p,
      part_index: i + 4,
      special_playlist_index: i + 4,
    }));

    const spArc: Special = {
      ...makeSpecial('sp-arc-m3', 'M3 연작 특집', [ep1, ep2, ep3], {
        playlistId: 'PL_REV_M3',
      }),
      special_type: 'multi_arc',
      entry_episode_id: ep1.episode_id,
      sub_arc_chapters: [
        {
          chapter_id: 'ch-1',
          title_ko: '전반부 (1~2화)',
          episode_ids: [ep1.episode_id, ep2.episode_id],
          summary_ko: '전반부 요약',
        },
        {
          chapter_id: 'ch-2',
          title_ko: '후반부 (3화)',
          episode_ids: [ep3.episode_id],
          summary_ko: '후반부 요약',
        },
      ],
    };

    const revPl: PlaylistEntry = {
      playlist_id: 'PL_REV_M3',
      title: '역순 특집 목록',
      channel_id: 'UCG5bAssl2H0wjLG4BEv5ScQ',
      channel_name: '옛드',
      kind: 'curated_official_special',
      verified_official_only: true,
      special_id: 'sp-arc-m3',
      episode_id: null,
      video_ids: [ep3.youtube.parts[0].video_id, ep1.youtube.parts[0].video_id],
      item_count: 2,
      total_duration_sec: 3600,
      is_reverse_order: true,
    };

    const dataset: ArchiveDataset = {
      eras: [
        {
          era_id: 'era-4-golden-6',
          name_ko: '황금기',
          short_label: '황금기',
          start_date: '2008-06-07',
          end_date: '2012-07-21',
          episode_count: 3,
          summary_ko: '전성기',
          core_cast: ['유재석', '박명수'],
        },
      ],
      ontology: {
        ...makeOntology(),
        years: [
          {
            year: 2011,
            episode_count: 3,
            era_ids: ['era-4-golden-6'],
            key_cast: ['유재석', '박명수'],
            availability_counts: { full_available: 3, partial_available: 0, segmented_only: 0, unavailable_on_youtube: 0 },
            highlight_special_ids: ['sp-arc-m3'],
          },
        ],
        graph_nodes: [
          { id: 'group:chase', kind: 'series_group', label_ko: '추격전 계보', short_label_ko: '추격전 계보', cluster_id: 'chase' },
          { id: 'sp-arc-m3', kind: 'special', label_ko: 'M3 연작 특집', short_label_ko: 'M3 연작', cluster_id: 'chase', special_id: 'sp-arc-m3', era_id: 'era-4-golden-6', year: 2011, episode_count: 3, availability_status: 'full_available' },
        ],
        graph_edges: [
          { id: 'e1', source: 'group:chase', target: 'sp-arc-m3', kind: 'same_format', weight: 2 },
        ],
      },
      specials: [spArc],
      episodes: [ep1, ep2, ep3],
      youtubeCatalog: [],
      playlists: [revPl],
      coverageReport: {
        generated_at: '2026-12-26T00:00:00Z',
        total_episodes: 3,
        status_counts: { full_available: 3, partial_available: 0, segmented_only: 0, unavailable_on_youtube: 0 },
        tier_counts: { original_full_part: 3, original_single_full: 0, original_segmented_playlist: 0, edited_highlight: 0, edited_compilation: 0, unavailable: 0 },
        total_youtube_videos_scanned: 7,
        unique_catalog_videos: 7,
        dedup_removed_total: 0,
        excluded_edited_count: 0,
        excluded_live_or_invalid_count: 0,
        unmatched_episode_ids: [],
        ko_source_counts: { youtube_official: 0, kowiki: 0, curated_ko: 3, enwiki_localized: 0 },
      },
    };
    setDatasetForTest(dataset);

    // 1. QuickLaunchCard: cold-start MUST land on ep1 (Part 1), and Continue Watching normalizes [4,5,6] -> 1/3번째 영상
    let watchState = createEmptyWatchState();
    watchState = togglePartWatched(watchState, ep3, 4, true, '2026-12-26T10:00:00Z');
    render(
      <QuickLaunchCard
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
        onOpenYouTubeGuide={vi.fn()}
        onGoExploreSpecials={vi.fn()}
        onGoExploreBeginner={vi.fn()}
        onGoTaste={vi.fn()}
      />
    );
    expect(screen.getByTestId('today-mudo-card').textContent).toContain('연작 특집 (1)');
    expect(screen.getByTestId('today-series-entry-badge').textContent).toContain('특집 1화부터 · 총 3화 연작');
    const continueText = screen.getByTestId(`continue-item-${ep3.episode_id}`).textContent ?? '';
    expect(continueText).toContain('다음 2/3번째 영상');
    expect(continueText).not.toContain('4/3편');
    expect(continueText).not.toContain('5/3편');

    // 2. DetailDrawer: normalized 1편/2편/3편 ordinals + single chronological reverse-order button + SpecialArcVisualizer + sub_arc_chapters
    cleanup();
    const { container: drawerContainer } = render(
      <DetailDrawer
        episode={ep3}
        dataset={dataset}
        era={dataset.eras[0]}
        special={spArc}
        specialEpisodes={[ep1, ep2, ep3]}
        specialPlaylist={revPl}
        relatedSpecials={[]}
        ontology={dataset.ontology}
        watchState={watchState}
        urlMode="https"
        onClose={vi.fn()}
        onSelectEpisode={vi.fn()}
        onSelectSpecial={vi.fn()}
        onToggleWatched={vi.fn()}
        onTogglePartWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onSelectOntologyTag={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('part-ordinal-label-4').textContent).toBe('1편');
    expect(screen.getByTestId('part-ordinal-label-5').textContent).toBe('2편');
    expect(screen.getByTestId('part-ordinal-label-6').textContent).toBe('3편');
    expect(screen.getByTestId(`special-arc-viz-${spArc.special_id}`)).toBeDefined();
    expect(screen.getByTestId(`special-sub-chapters-${spArc.special_id}`)).toBeDefined();
    // Single chronological watch_videos CTA for reverse-order (no duplicate detail-special-full-link!)
    expect(drawerContainer.querySelectorAll('[data-testid="detail-special-full-link"]')).toHaveLength(0);
    expect(drawerContainer.querySelectorAll('[data-testid="detail-special-chronological-queue-link"]')).toHaveLength(1);

    // 3. TastePicker: cold-start shows "1화부터 YouTube 바로 재생"; partially watched shows BOTH 이어보기 & 1화부터 다시 보기
    cleanup();
    render(
      <TastePicker
        dataset={dataset}
        watchState={createEmptyWatchState()}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('taste-option-opt_chase'));
    fireEvent.click(screen.getByTestId('taste-submit-btn'));
    expect(screen.getByTestId('taste-rec-launch-1').textContent).toContain('1화부터');
    expect(screen.queryByTestId('taste-rec-restart-1')).toBeNull();

    cleanup();
    const partialWatch = toggleEpisodeWatched(createEmptyWatchState(), ep1, true);
    render(
      <TastePicker
        dataset={dataset}
        watchState={partialWatch}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('taste-option-opt_chase'));
    fireEvent.click(screen.getByTestId('taste-submit-btn'));
    expect(screen.getByTestId('taste-rec-launch-1').textContent).toContain('이어보기 (2화부터)');
    expect(screen.getByTestId('taste-rec-restart-1').textContent).toContain('1화부터 다시 보기');

    // 4. OntologyExplorer 4 tabs + ArchiveStructureViz + OntologyGraphView node inspector
    cleanup();
    let curFilters = { ...DEFAULT_EXPLORE_FILTERS };
    const { rerender: rerenderExplore } = render(
      <OntologyExplorer
        dataset={dataset}
        watchState={partialWatch}
        urlMode="https"
        filters={curFilters}
        onFiltersChange={(next) => {
          curFilters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('explore-mode-specials')).toBeDefined();
    expect(screen.getByTestId('explore-mode-episodes')).toBeDefined();
    expect(screen.getByTestId('explore-mode-structure')).toBeDefined();
    expect(screen.getByTestId('explore-mode-ontology')).toBeDefined();

    curFilters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'structure' };
    rerenderExplore(
      <OntologyExplorer
        dataset={dataset}
        watchState={partialWatch}
        urlMode="https"
        filters={curFilters}
        onFiltersChange={(next) => {
          curFilters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('archive-structure-viz')).toBeDefined();
    expect(screen.getByTestId('year-matrix-row-2011')).toBeDefined();

    curFilters = { ...DEFAULT_EXPLORE_FILTERS, viewMode: 'ontology' };
    rerenderExplore(
      <OntologyExplorer
        dataset={dataset}
        watchState={partialWatch}
        urlMode="https"
        filters={curFilters}
        onFiltersChange={(next) => {
          curFilters = next;
        }}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('ontology-graph-view')).toBeDefined();
    fireEvent.click(screen.getByTestId('graph-node-sp-arc-m3'));
    expect(screen.getByTestId('graph-node-inspector').textContent).toContain('M3 연작 특집');
  });
});
