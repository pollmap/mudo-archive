import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  ArchiveDataset,
  CoverageReport,
  Episode,
  Era,
  OntologyConfig,
  PlaylistEntry,
  Special,
  YouTubeCatalogItem,
} from '../types/archive';
import {
  clearDatasetCache,
  getEpisodeById,
  getEpisodesForSpecial,
  getPlaylistById,
  setDatasetForTest,
} from '../lib/dataLoader';
import { buildSeriesEntryUnits, buildUnitLinkPlan } from '../lib/seriesEntry';
import { getEpisodeThumbnailUrls } from '../components/ThumbnailImage';
import BrowseGridView, { DEFAULT_BROWSE_FILTERS } from '../components/BrowseGridView';
import DetailModal from '../components/DetailModal';
import InstantRandomView from '../components/InstantRandomView';
import NetflixHeader from '../components/NetflixHeader';
import TitleCard from '../components/TitleCard';
import Top10Rail from '../components/Top10Rail';
import DnaRadarViz from '../components/atlas/DnaRadarViz';
import LineageContactAtlas from '../components/atlas/LineageContactAtlas';
import MultidimExplorerViz from '../components/atlas/MultidimExplorerViz';

const DATA_DIR = path.resolve(__dirname, '../../../data');

const FORBIDDEN_TERMS = [
  '온톨로지',
  'X축',
  '내 기록',
  '봤어요',
  '시청 완료',
  '시청 완료 체크',
  '찜한 화',
  '안 본 화',
  '취향 추천',
  '1 / 5단계',
] as const;

function readDataJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8')) as T;
}

function loadRealDataset(): ArchiveDataset {
  return {
    eras: readDataJson<Era[]>('eras.json'),
    ontology: readDataJson<OntologyConfig>('ontology.json'),
    specials: readDataJson<Special[]>('specials.json'),
    episodes: readDataJson<Episode[]>('episodes.json'),
    youtubeCatalog: readDataJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
    playlists: readDataJson<PlaylistEntry[]>('playlists.json'),
    coverageReport: readDataJson<CoverageReport>('coverage_report.json'),
  };
}

function assertNoForbiddenTerms(text: string, contextLabel: string): void {
  for (const term of FORBIDDEN_TERMS) {
    expect(text, `[${contextLabel}] Forbidden term "${term}" leaked`).not.toContain(term);
  }
}

describe('M4 Overhaul Quality Black-Box Acceptance & Regression Suite', () => {
  let dataset: ArchiveDataset;

  beforeAll(() => {
    dataset = loadRealDataset();
    setDatasetForTest(dataset);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  afterAll(() => {
    clearDatasetCache();
  });

  describe('1. DetailModal deduplication & multi-episode still strip', () => {
    it('omits duplicate red special title badge when single-episode special.title_ko equals episode.title_ko', () => {
      const ep = getEpisodeById('ic-s03-e142', dataset)!;
      expect(ep).toBeDefined();
      expect(ep.title_ko).toContain("소녀시대 'Gee' 패러디");
      const special = dataset.specials.find((s) => s.special_id === ep.special_id)!;
      expect(special).toBeDefined();
      expect(special.title_ko.trim()).toBe(ep.title_ko.trim());

      render(
        <DetailModal
          episode={ep}
          dataset={dataset}
          era={dataset.eras.find((e) => e.era_id === ep.era_id)}
          special={special}
          specialEpisodes={getEpisodesForSpecial(special.special_id, dataset)}
          relatedSpecials={[]}
          urlMode="https"
          onClose={vi.fn()}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const modal = screen.getByTestId('detail-modal');
      const heading = modal.querySelector('h2');
      expect(heading?.textContent).toBe(ep.title_ko);

      // Should appear in <h2> only, NOT duplicated in a red special badge above <h2>
      const redBadges = Array.from(modal.querySelectorAll('span')).filter((el) =>
        el.className.includes('bg-[#E50914]')
      );
      expect(redBadges.some((el) => el.textContent?.trim() === special.title_ko.trim())).toBe(
        false
      );
      assertNoForbiddenTerms(modal.textContent ?? '', 'DetailModal-single-special-same-title');
    });

    it('renders the special badge when special.title_ko differs from episode.title_ko', () => {
      const ep = getEpisodeById('ic-s03-e110', dataset)!;
      const special = dataset.specials.find((s) => s.special_id === ep.special_id)!;
      expect(special.title_ko.trim()).not.toBe(ep.title_ko.trim());

      render(
        <DetailModal
          episode={ep}
          dataset={dataset}
          era={dataset.eras.find((e) => e.era_id === ep.era_id)}
          special={special}
          specialEpisodes={getEpisodesForSpecial(special.special_id, dataset)}
          relatedSpecials={[]}
          urlMode="https"
          onClose={vi.fn()}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const modal = screen.getByTestId('detail-modal');
      const redBadges = Array.from(modal.querySelectorAll('span')).filter((el) =>
        el.className.includes('bg-[#E50914]')
      );
      expect(redBadges.some((el) => el.textContent?.trim() === special.title_ko.trim())).toBe(
        true
      );
    });

    it('excludes regular cast overlapping guests (ic-s03-e110 전진) while preserving genuine future-cast guests (ic-s03-e165 조세호)', () => {
      // Case A: ic-s03-e110 has 전진 in both cast_members and guests -> 전진 must not appear in detail-guest-members
      const ep110 = getEpisodeById('ic-s03-e110', dataset)!;
      expect(ep110.cast_members).toContain('전진');
      expect(ep110.guests).toContain('전진');
      const sp110 = dataset.specials.find((s) => s.special_id === ep110.special_id)!;

      render(
        <DetailModal
          episode={ep110}
          dataset={dataset}
          special={sp110}
          specialEpisodes={getEpisodesForSpecial(sp110.special_id, dataset)}
          relatedSpecials={[]}
          urlMode="https"
          onClose={vi.fn()}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      expect(screen.getByTestId('detail-cast-members').textContent).toContain('전진');
      expect(screen.queryByTestId('detail-guest-members')).toBeNull();

      cleanup();

      // Case B: ic-s03-e165 has 조세호 as a guest before becoming regular cast -> preserved in detail-guest-members
      const ep165 = getEpisodeById('ic-s03-e165', dataset)!;
      expect(ep165.guests).toContain('조세호');
      expect(ep165.cast_members).not.toContain('조세호');
      const sp165 = dataset.specials.find((s) => s.special_id === ep165.special_id)!;

      render(
        <DetailModal
          episode={ep165}
          dataset={dataset}
          special={sp165}
          specialEpisodes={getEpisodesForSpecial(sp165.special_id, dataset)}
          relatedSpecials={[]}
          urlMode="https"
          onClose={vi.fn()}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      expect(screen.getByTestId('detail-cast-members').textContent).not.toContain('조세호');
      expect(screen.getByTestId('detail-guest-members').textContent).toContain('조세호');
    });

    it('renders detail-arc-still-* horizontal gallery cells for multi-episode specials without reusing detail-part-thumb-*', () => {
      const sp = dataset.specials.find((s) => s.special_id === 'sp-money-bag')!;
      const spEpisodes = getEpisodesForSpecial(sp.special_id, dataset);
      const entryEp = getEpisodeById(sp.entry_episode_id ?? spEpisodes[0].episode_id, dataset)!;

      const { container } = render(
        <DetailModal
          episode={entryEp}
          dataset={dataset}
          special={sp}
          specialEpisodes={spEpisodes}
          specialPlaylist={sp.playlist_id ? getPlaylistById(sp.playlist_id, dataset) : undefined}
          relatedSpecials={[]}
          urlMode="https"
          onClose={vi.fn()}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const arcStills = container.querySelectorAll('[data-testid^="detail-arc-still-"]');
      const partThumbs = container.querySelectorAll('[data-testid^="detail-part-thumb-"]');
      expect(arcStills.length).toBeGreaterThanOrEqual(2);
      expect(partThumbs.length).toBeGreaterThanOrEqual(1);

      for (const still of Array.from(arcStills)) {
        expect(still.getAttribute('data-testid')).not.toMatch(/^detail-part-thumb-/);
        expect(still.querySelector('[data-testid^="detail-part-thumb-"]')).toBeNull();
        expect(still.querySelector('.grid-cols-2')).toBeNull();
      }
    });
  });

  describe('2. Single 16:9 card thumbnails & NetflixHeader crisp editorial lockup', () => {
    it('renders single 16:9 ThumbnailImage without grid-cols-2 portrait 8:9 split containers across TitleCard, Top10Rail, and InstantRandomView', () => {
      const units = buildSeriesEntryUnits(dataset);
      const multiUnit = units.find(
        (u) => u.kind === 'special' && u.orderedArc.length >= 2 && u.special?.special_id === 'sp-money-bag'
      )!;
      expect(multiUnit).toBeDefined();

      // TitleCard rail & grid
      for (const variant of ['rail', 'grid'] as const) {
        const { container } = render(
          <TitleCard
            unit={multiUnit}
            dataset={dataset}
            urlMode="https"
            variant={variant}
            onOpenDetail={vi.fn()}
            onOpenQueueSheet={vi.fn()}
          />
        );
        const card = container.querySelector(`[data-testid="title-card-${multiUnit.id}"]`)!;
        expect(card).not.toBeNull();
        expect(card.querySelector('.grid-cols-2')).toBeNull();
        expect(card.querySelectorAll('img').length).toBeGreaterThanOrEqual(1);
        cleanup();
      }

      // Top10Rail
      const topUnits = units.filter((u) => u.kind === 'special' && u.orderedArc.length >= 2).slice(0, 5);
      const { container: topContainer } = render(
        <Top10Rail
          title="TOP 10 테스트"
          items={topUnits}
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      expect(topContainer.querySelector('.grid-cols-2')).toBeNull();
      expect(topContainer.querySelectorAll('img').length).toBe(topUnits.length);
      cleanup();

      // InstantRandomView
      const { container: randContainer } = render(
        <InstantRandomView
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      const randCards = randContainer.querySelectorAll('[data-testid^="random-rec-card-"]');
      expect(randCards.length).toBe(6);
      for (const card of Array.from(randCards)) {
        expect(card.querySelector('.grid-cols-2')).toBeNull();
      }
    });

    it('renders NetflixHeader with crisp editorial lockup (no .mudo-logo-sticker halo) and zero FORBIDDEN_TERMS', () => {
      const { container } = render(
        <NetflixHeader
          activeTab="home"
          onTabChange={vi.fn()}
          searchQuery=""
          onSearchChange={vi.fn()}
          onShufflePick={vi.fn()}
          urlMode="https"
          onOpenYouTubeGuide={vi.fn()}
        />
      );

      const header = screen.getByTestId('netflix-header');
      expect(header.querySelector('.mudo-logo-sticker')).toBeNull();
      const logoImg = header.querySelector('img');
      expect(logoImg).not.toBeNull();
      expect(logoImg?.getAttribute('style') ?? '').not.toContain('drop-shadow');
      assertNoForbiddenTerms(container.textContent ?? '', 'NetflixHeader');
    });
  });

  describe('4. Gate 2 Regression Fixes (Cache-cleared reverse-order, Radar key reset, Browse mobile grid)', () => {
    it('resolves reverse-order sp-s01-reckless-challenge safely after clearDatasetCache() without leaking playlist?list=PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ', () => {
      const units = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: false });
      const recklessUnit = units.find((u) => u.id === 'sp-s01-reckless-challenge')!;
      expect(recklessUnit).toBeDefined();

      clearDatasetCache();
      try {
        // 1) buildUnitLinkPlan with explicit dataset
        const unitPlan = buildUnitLinkPlan(recklessUnit, 'https', dataset);
        expect(unitPlan.isAvailable).toBe(true);
        expect(unitPlan.primaryUrl).toContain('watch_videos');
        expect(unitPlan.primaryUrl).not.toContain('PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ');
        expect(unitPlan.batches.every((b) => !b.url.includes('PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ'))).toBe(true);

        // 2) MultidimExplorerViz clicking sp-s01-reckless-challenge bubble & play CTA
        const onQueueExplorer = vi.fn();
        const { container: expContainer } = render(
          <MultidimExplorerViz
            dataset={dataset}
            urlMode="https"
            onOpenDetail={vi.fn()}
            onOpenQueueSheet={onQueueExplorer}
          />
        );
        fireEvent.click(within(expContainer).getByTestId('atlas-4d-bubble-sp-s01-reckless-challenge'));
        expect(expContainer.textContent).toContain('무모한 도전');
        const playLink = within(expContainer).getByRole('link', { name: /1화부터 바로 재생/ }) as HTMLAnchorElement;
        expect(playLink.href).toContain('https://www.youtube.com/watch_videos?video_ids=');
        expect(playLink.href).not.toContain('playlist?list=PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ');
        expect(expContainer.innerHTML).not.toContain('PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ');
        cleanup();

        // 3) DnaRadarViz & LineageContactAtlas resolve cleanly with cache cleared
        const onQueueRadar = vi.fn();
        const { container: radarContainer } = render(
          <DnaRadarViz
            dataset={dataset}
            urlMode="https"
            onOpenDetail={vi.fn()}
            onOpenQueueSheet={onQueueRadar}
          />
        );
        fireEvent.click(within(radarContainer).getByTestId('atlas-radar-mode-specials'));
        fireEvent.click(within(radarContainer).getByRole('button', { name: /토요일! 토요일은 가수다/ }));
        expect(radarContainer.innerHTML).not.toContain('PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ');
        cleanup();

        const onQueueLineage = vi.fn();
        const { container: linContainer } = render(
          <LineageContactAtlas
            dataset={dataset}
            urlMode="https"
            onOpenDetail={vi.fn()}
            onOpenQueueSheet={onQueueLineage}
          />
        );
        fireEvent.click(within(linContainer).getByTestId('atlas-lineage-node-sp-totoga-1'));
        expect(linContainer.innerHTML).not.toContain('PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ');
      } finally {
        setDatasetForTest(dataset);
      }
    });

    it('updates DnaRadarViz readout <img> src to 토토가 1 repEpisode thumbnail when selected', () => {
      const totogaSp = dataset.specials.find((s) => s.special_id === 'sp-totoga-1')!;
      const totogaEntryId = totogaSp.entry_episode_id ?? totogaSp.episode_ids[0];
      const totogaEp = getEpisodeById(totogaEntryId, dataset)!;
      const expectedThumbUrl = getEpisodeThumbnailUrls(totogaEp).thumbnailUrl!;
      expect(expectedThumbUrl).toBeTruthy();

      const { container } = render(
        <DnaRadarViz
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      fireEvent.click(within(container).getByTestId('atlas-radar-mode-specials'));
      const beforeImg = container.querySelector('img') as HTMLImageElement;
      expect(beforeImg).not.toBeNull();
      const beforeSrc = beforeImg.src;

      fireEvent.click(within(container).getByRole('button', { name: /토요일! 토요일은 가수다/ }));
      const afterImg = container.querySelector('img') as HTMLImageElement;
      expect(afterImg).not.toBeNull();
      expect(afterImg.src).toBe(expectedThumbUrl);
      expect(afterImg.src).not.toBe(beforeSrc);
    });

    it('renders BrowseGridView 원본 완편만 and 초기화 inside a shared col-span-2 sm:col-span-1 mobile wrapper with differentiated specials vs episodes views', () => {
      render(
        <BrowseGridView
          dataset={dataset}
          mode="specials"
          filters={DEFAULT_BROWSE_FILTERS}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const onlyFullBtn = screen.getByTestId('toggle-only-full');
      const resetBtn = screen.getByTestId('reset-filters-btn');
      expect(onlyFullBtn.textContent).toContain('원본 완편만');
      expect(resetBtn.textContent).toContain('초기화');
      expect(onlyFullBtn.parentElement).toBe(resetBtn.parentElement);
      expect(onlyFullBtn.parentElement?.className).toContain('col-span-2');
      expect(onlyFullBtn.parentElement?.className).toContain('sm:col-span-1');
      expect(screen.queryByTestId('browse-timeline-strip')).toBeNull();
      expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');

      cleanup();
      render(
        <BrowseGridView
          dataset={dataset}
          mode="episodes"
          filters={DEFAULT_BROWSE_FILTERS}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const epOnlyFullBtn = screen.getByTestId('toggle-only-full');
      const epResetBtn = screen.getByTestId('reset-filters-btn');
      expect(epOnlyFullBtn.parentElement).toBe(epResetBtn.parentElement);
      expect(epOnlyFullBtn.parentElement?.className).toContain('col-span-2');
      expect(epOnlyFullBtn.parentElement?.className).toContain('sm:col-span-1');
      expect(screen.getByTestId('browse-timeline-strip')).toBeDefined();
      expect(screen.getByTestId('episode-era-pill-all')).toBeDefined();
    });
  });
});
