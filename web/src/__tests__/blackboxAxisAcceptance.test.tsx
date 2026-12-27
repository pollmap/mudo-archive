import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import { buildArchiveAverageDna } from '../lib/atlasVizData';
import App from '../App';
import ArchiveAtlasSection from '../components/ArchiveAtlasSection';
import BrowseGridView, { DEFAULT_BROWSE_FILTERS } from '../components/BrowseGridView';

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
  '(예시)',
  '미확보',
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

function mockArchiveFetch(dataset: ArchiveDataset): void {
  const fileMap: Record<string, unknown> = {
    'eras.json': dataset.eras,
    'ontology.json': dataset.ontology,
    'specials.json': dataset.specials,
    'episodes.json': dataset.episodes,
    'youtube_catalog.json': dataset.youtubeCatalog,
    'playlists.json': dataset.playlists,
    'coverage_report.json': dataset.coverageReport,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const fileName = String(input).split('/').pop() ?? '';
    return new Response(JSON.stringify(fileMap[fileName]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('Black-Box Axis Acceptance Suite (Atlas 01-04, Specials vs Episodes, Isolation & Rails)', () => {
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

  describe('Axis 1: ArchiveAtlasSection (4 chapters, zero geo/map, factual copy, interactive controls)', () => {
    it('renders 4 chapters (01~04), zero map/geo text, accurate 2011·2016 53화 and 2018 종영 12화 copy', () => {
      const { container } = render(
        <ArchiveAtlasSection
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
          onSelectYearFilter={vi.fn()}
        />
      );

      const atlas = screen.getByTestId('archive-atlas-section');
      const fullText = atlas.textContent ?? '';

      // Zero map/geo text or DOM nodes
      expect(screen.queryByTestId('atlas-geo-map')).toBeNull();
      expect(container.querySelector('#atlas-sec-geo')).toBeNull();
      expect(fullText).not.toContain('촬영지 지도');
      expect(fullText).not.toContain('촬영지');
      expect(fullText).not.toContain('지도');

      // 4 chapters numbered 01~04
      const nav = within(atlas).getByRole('navigation', { name: '아틀라스 장 이동' });
      const navButtons = within(nav).getAllByRole('button');
      expect(navButtons).toHaveLength(4);
      expect(navButtons.map((b) => b.textContent?.slice(0, 2))).toEqual(['01', '02', '03', '04']);

      expect(fullText).toContain('01 · TEMPORAL STREAM · 2005–2018');
      expect(fullText).toContain('02 · CONTENT DNA RADAR · 6 AXES');
      expect(fullText).toContain('03 · ARCHIVE DISTRIBUTION');
      expect(fullText).toContain('04 · SIGNATURE LINEAGES & CONTACT SHEET');

      // Factual copy for 2011/2016 53화 & 2018 종영 12화
      expect(fullText).toContain('2011·2016년 53화');
      expect(fullText).toContain('2011 53화 정점');
      expect(fullText).toContain('2016 53화 정점');
      expect(fullText).toContain('2018 종영 12화');
      expect(fullText).not.toContain('2008년 51화의 정점');

      assertNoForbiddenTerms(fullText, 'Axis1-Atlas-Copy');
    });

    it('supports interactive genre highlight, episode stepper, and radar delta vs archive average', () => {
      render(
        <ArchiveAtlasSection
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
          onSelectYearFilter={vi.fn()}
        />
      );

      // Interactive genre highlight in 01 TemporalStreamMatrix
      const streamgraph = screen.getByTestId('atlas-streamgraph');
      const chaseLegendBtn = within(streamgraph).getByRole('button', { name: '추격전' });
      fireEvent.click(chaseLegendBtn);
      expect(chaseLegendBtn.getAttribute('aria-pressed')).toBe('true');
      expect(streamgraph.textContent).toContain('추격전');

      // Episode stepper (이전 화 / 다음 화) in inspector
      const inspector = screen.getByTestId('atlas-episode-inspector');
      const initialReadout = inspector.textContent ?? '';
      const nextBtn = within(inspector).getByRole('button', { name: /다음 화/ });
      const prevBtn = within(inspector).getByRole('button', { name: /이전 화/ });

      fireEvent.click(nextBtn);
      expect(inspector.textContent).not.toBe(initialReadout);
      fireEvent.click(prevBtn);
      expect(inspector.textContent).toBe(initialReadout);

      // Radar delta vs archive average in 02 DnaRadarViz
      const radar = screen.getByTestId('atlas-dna-radar');
      const avgAxes = buildArchiveAverageDna(dataset);
      expect(avgAxes).toHaveLength(6);
      expect(radar.textContent).toContain('전체 평균 대비');
      expect(radar.textContent).toMatch(/[+-]\d+/);

      // Switch to representative specials (12 specials) & verify delta updates
      fireEvent.click(within(radar).getByTestId('atlas-radar-mode-specials'));
      fireEvent.click(within(radar).getAllByRole('button', { name: /2016 무한상사/ })[0]);
      expect(radar.textContent).toContain('2016 무한상사');
      expect(radar.textContent).toMatch(/[+-]\d+/);

      assertNoForbiddenTerms(
        screen.getByTestId('archive-atlas-section').textContent ?? '',
        'Axis1-Atlas-Interactive'
      );
    });
  });

  describe('Axis 2: Specials vs Episodes differentiation', () => {
    it('특집 defaults to multi (orderedArc.length >= 2 including sp-hanamana-3), renders SpecialSeriesCard arc chips & 1화부터 정주행, and hides browse-timeline-strip', () => {
      render(
        <BrowseGridView
          dataset={dataset}
          mode="specials"
          filters={{ ...DEFAULT_BROWSE_FILTERS }}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      expect(screen.queryByTestId('browse-episodes-list')).toBeNull();
      expect(screen.queryByTestId('browse-timeline-strip')).toBeNull();
      expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');

      const specialsList = screen.getByTestId('browse-specials-list');
      expect(specialsList.textContent).toContain('1화부터 정주행');
      expect(specialsList.textContent).toContain('1화');
      expect(specialsList.textContent).toContain('2화');

      // Verify sp-hanamana-3 (episode_count: 1 with entry_episode_id bridge -> orderedArc.length === 2) is included in default 'multi' scope
      cleanup();
      render(
        <BrowseGridView
          dataset={dataset}
          mode="specials"
          filters={{ ...DEFAULT_BROWSE_FILTERS, query: '하나마나 시즌3' }}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');
      const hanamanaCard = screen.getByTestId('title-card-sp-hanamana-3');
      expect(hanamanaCard.textContent).toContain('하나마나 시즌3');
      expect(hanamanaCard.textContent).toContain('2부작');
      expect(within(hanamanaCard).getByRole('button', { name: /1화/ })).toBeDefined();
      expect(within(hanamanaCard).getByRole('button', { name: /2화/ })).toBeDefined();
      assertNoForbiddenTerms(hanamanaCard.textContent ?? '', 'Axis2-SpecialSeriesCard-hanamana3');
    });

    it('전체 회차 renders browse-episodes-list, browse-timeline-strip, 6-era quick jump, full cast without omission, and episode-play-* never leaks special_playlist_id', () => {
      // Pick a real 2012 multi-part special episode that has a distinct special.playlist_id
      const targetSpecial = dataset.specials.find(
        (sp) =>
          sp.episode_count >= 2 &&
          Boolean(sp.playlist_id) &&
          sp.start_date.startsWith('2012')
      )!;
      expect(targetSpecial).toBeDefined();

      const targetEp = dataset.episodes.find(
        (ep) =>
          ep.special_id === targetSpecial.special_id &&
          ep.youtube.episode_playlist_id !== targetSpecial.playlist_id &&
          ep.cast_members.length >= 4
      )!;
      expect(targetEp).toBeDefined();

      const targetYear = Number(targetEp.air_date.slice(0, 4));
      render(
        <BrowseGridView
          dataset={dataset}
          mode="episodes"
          filters={{ ...DEFAULT_BROWSE_FILTERS, year: targetYear }}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      expect(screen.getByTestId('browse-episodes-list')).toBeDefined();
      expect(screen.queryByTestId('browse-specials-list')).toBeNull();

      // Exclusive browse-timeline-strip & 6-era quick jump pills
      const strip = screen.getByTestId('browse-timeline-strip');
      expect(within(strip).getByTestId(`browse-year-bar-${targetYear}`)).toBeDefined();

      for (const eraPillId of [
        'episode-era-pill-all',
        'episode-era-pill-era-1-reckless',
        'episode-era-pill-era-2-unreasonable',
        'episode-era-pill-era-3-early-classic',
        'episode-era-pill-era-4-golden-6',
        'episode-era-pill-era-5-10th-anniv',
        'episode-era-pill-era-6-late-finale',
      ]) {
        expect(screen.getByTestId(eraPillId)).toBeDefined();
      }

      // Full cast (0% omission) & episode-play-* never leaks special_playlist_id
      const castEl = screen.getByTestId(`episode-cast-${targetEp.episode_id}`);
      for (const member of targetEp.cast_members) {
        expect(castEl.textContent).toContain(member);
      }

      const playEl = screen.getByTestId(`episode-play-${targetEp.episode_id}`);
      const href = playEl.getAttribute('href') ?? '';
      if (href) {
        expect(href).not.toContain(targetSpecial.playlist_id!);
      }
      assertNoForbiddenTerms(
        screen.getByTestId('browse-grid-view').textContent ?? '',
        'Axis2-EpisodesGuideView'
      );
    });
  });

  describe('Axis 3 & Integration: App.tsx cross-tab filter isolation & rail-long-travel', () => {
    it('isolates episodes year filter from specials tab and keeps rail-long-travel including travel_variety with zero FORBIDDEN_TERMS', async () => {
      clearDatasetCache();
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      mockArchiveFetch(dataset);

      const { container } = render(<App />);
      await waitFor(() => {
        expect(screen.getByTestId('hero-billboard')).toBeDefined();
      });

      // Verify rail-long-travel includes travel_variety items
      const longTravelRail = screen.getByTestId('rail-long-travel');
      const travelIds = new Set<string>([
        ...dataset.specials
          .filter((sp) => sp.ontology.format.includes('travel_variety'))
          .map((sp) => sp.special_id),
        ...dataset.episodes
          .filter((ep) => ep.ontology.format.includes('travel_variety'))
          .map((ep) => ep.episode_id),
      ]);
      const railCards = Array.from(
        longTravelRail.querySelectorAll('[data-testid^="title-card-"]')
      ).map((el) => (el.getAttribute('data-testid') ?? '').replace(/^title-card-/, ''));
      expect(railCards.some((id) => travelIds.has(id))).toBe(true);

      // Clicking see-all on rail-long-travel navigates to specials with both long_project & travel_variety
      fireEvent.click(screen.getByTestId('rail-long-travel-see-all'));
      const badge = screen.getByTestId('active-format-filter-badge');
      expect(badge.textContent).toContain('장기 도전 · 해외 특집');
      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      fireEvent.click(screen.getByTestId('reset-filters-btn'));

      // Cross-tab filter isolation: select 2012 in episodes -> switch to specials -> specials must NOT be filtered to 2012 or zeroed out
      fireEvent.click(screen.getByTestId('nav-tab-episodes'));
      expect(screen.getByTestId('browse-episodes-list')).toBeDefined();
      expect(screen.getByTestId('browse-timeline-strip')).toBeDefined();

      fireEvent.click(screen.getByTestId('browse-year-bar-2012'));
      expect(screen.getByTestId('browse-timeline-clear')).toBeDefined();

      // Switch to Specials tab
      fireEvent.click(screen.getByTestId('nav-tab-specials'));
      const specialsList = screen.getByTestId('browse-specials-list');
      expect(screen.queryByTestId('browse-timeline-strip')).toBeNull();
      expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');
      // 2005 reckless challenge (not 2012!) must still be rendered in specials because year filter is isolated to episodes
      expect(within(specialsList).getByTestId('title-card-sp-s01-reckless-challenge')).toBeDefined();

      // Switch back to Episodes tab: 2012 year filter should remain preserved there
      fireEvent.click(screen.getByTestId('nav-tab-episodes'));
      expect(screen.getByTestId('browse-timeline-clear')).toBeDefined();

      assertNoForbiddenTerms(container.textContent ?? '', 'Axis3-App-CrossTab-Isolation');
    });
  });
});
