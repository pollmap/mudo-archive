import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import { getEraCastMembers, getSpecialCastMembers } from '../lib/seriesEntry';
import { createEmptyWatchState } from '../lib/watchStore';
import ArchiveStructureViz from '../components/ArchiveStructureViz';
import DetailDrawer from '../components/DetailDrawer';
import EpisodeCard from '../components/EpisodeCard';
import OntologyExplorer, { DEFAULT_EXPLORE_FILTERS } from '../components/OntologyExplorer';
import OntologyGraphView from '../components/OntologyGraphView';
import TastePicker from '../components/TastePicker';
import XAxisArchiveTimeline from '../components/XAxisArchiveTimeline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(WEB_DIR, 'public');
const PUBLIC_DATA_DIR = path.join(PUBLIC_DIR, 'data');

function readPublicJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename), 'utf8')) as T;
}

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe('MUDOFLIX M4 Overhaul Acceptance & Regression Suite', () => {
  let dataset: ArchiveDataset;

  beforeAll(() => {
    dataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    setDatasetForTest(dataset);
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(() => {
    clearDatasetCache();
  });

  describe('1. Brand assets, HTML metadata, and dark PWA manifest', () => {
    it('contains zero legacy .svg files in web/public and ships all dark PNG/ICO/OG assets', () => {
      const publicFiles = listFilesRecursive(PUBLIC_DIR);
      const svgFiles = publicFiles.filter((f) => f.toLowerCase().endsWith('.svg'));
      expect(svgFiles).toEqual([]);

      const requiredAssets = [
        'favicon.ico',
        'og-image.png',
        'icons/favicon-16x16.png',
        'icons/favicon-32x32.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/apple-touch-icon-180.png',
        'brand/mudo-logo.png',
      ];
      for (const rel of requiredAssets) {
        const target = path.join(PUBLIC_DIR, rel);
        expect(fs.existsSync(target), `Missing required asset: ${rel}`).toBe(true);
        expect(fs.statSync(target).size, `Empty asset: ${rel}`).toBeGreaterThan(100);
      }
    });

    it('verifies index.html cache-busted favicons, #141414 theme-color, absolute OG/Twitter URLs, and manifest.webmanifest', () => {
      const html = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
      expect(html).toContain('<meta name="theme-color" content="#141414"');
      expect(html).toContain('./favicon.ico?v=20261226');
      expect(html).toContain('./icons/favicon-16x16.png?v=20261226');
      expect(html).toContain('./icons/favicon-32x32.png?v=20261226');
      expect(html).toContain('./icons/apple-touch-icon-180.png?v=20261226');
      expect(html).toContain('property="og:url" content="https://pollmap.github.io/mudo-archive/"');
      expect(html).toContain('property="og:image" content="https://pollmap.github.io/mudo-archive/og-image.png?v=20261226"');
      expect(html).toContain('name="twitter:image" content="https://pollmap.github.io/mudo-archive/og-image.png?v=20261226"');
      expect(html).toContain('name="twitter:card" content="summary_large_image"');

      const manifest = JSON.parse(
        fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')
      ) as {
        background_color: string;
        theme_color: string;
        icons: Array<{ sizes: string; purpose?: string; src: string }>;
      };
      expect(manifest.background_color).toBe('#141414');
      expect(manifest.theme_color).toBe('#141414');

      const has192Any = manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any');
      const has192Maskable = manifest.icons.some(
        (i) => i.sizes === '192x192' && i.purpose === 'maskable'
      );
      const has512Any = manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any');
      const has512Maskable = manifest.icons.some(
        (i) => i.sizes === '512x512' && i.purpose === 'maskable'
      );
      expect(has192Any).toBe(true);
      expect(has192Maskable).toBe(true);
      expect(has512Any).toBe(true);
      expect(has512Maskable).toBe(true);
    });
  });

  describe('2. Zero-truncation cast display across helpers and all UI views', () => {
    it('extracts complete cast members for era-1, era-2, and multi-episode specials via seriesEntry helpers', () => {
      const era1 = dataset.eras.find((e) => e.era_id === 'era-1-reckless')!;
      const era2 = dataset.eras.find((e) => e.era_id === 'era-2-unreasonable')!;

      const era1Cast = getEraCastMembers(era1, dataset.episodes);
      expect(era1Cast).toEqual(expect.arrayContaining(['유재석', '박명수', '정형돈', '노홍철', '표영호', '이켠']));
      expect(era1Cast.length).toBeGreaterThanOrEqual(6);

      const era2Cast = getEraCastMembers(era2, dataset.episodes);
      expect(era2Cast).toEqual(
        expect.arrayContaining(['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하', '이윤석', '조혜련'])
      );
      expect(era2Cast.length).toBeGreaterThanOrEqual(8);

      const richSpecial = dataset.specials.find(
        (sp) => getSpecialCastMembers(sp, dataset).length >= 7
      )!;
      expect(richSpecial).toBeDefined();
      const spCast = getSpecialCastMembers(richSpecial, dataset);
      expect(spCast.length).toBeGreaterThanOrEqual(7);
    });

    it('renders full cast lists without 3-member truncation in EpisodeCard, OntologyExplorer, ArchiveStructureViz, DetailDrawer, and TastePicker', () => {
      // A. EpisodeCard with 7+ cast members
      const richEpisode = dataset.episodes.find((ep) => ep.cast_members.length >= 7)!;
      expect(richEpisode).toBeDefined();
      render(
        <EpisodeCard
          episode={richEpisode}
          watchStatus="unwatched"
          isBookmarked={false}
          urlMode="https"
          tagLabelMap={new Map()}
          onOpenDetail={vi.fn()}
          onToggleWatched={vi.fn()}
          onToggleBookmark={vi.fn()}
        />
      );
      const epCastEl = screen.getByTestId(`episode-cast-${richEpisode.episode_id}`);
      for (const member of richEpisode.cast_members) {
        expect(epCastEl.textContent).toContain(member);
      }

      // B. OntologyExplorer Special Card with 7+ cast members
      cleanup();
      const richSpecial = dataset.specials.find(
        (sp) => getSpecialCastMembers(sp, dataset).length >= 7
      )!;
      const expectedSpCast = getSpecialCastMembers(richSpecial, dataset);
      render(
        <OntologyExplorer
          dataset={dataset}
          watchState={createEmptyWatchState()}
          urlMode="https"
          filters={{ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', query: richSpecial.title_ko }}
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onToggleWatched={vi.fn()}
          onToggleBookmark={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      const spCastEl = screen.getByTestId(`special-cast-${richSpecial.special_id}`);
      for (const member of expectedSpCast) {
        expect(spCastEl.textContent).toContain(member);
      }

      // C. ArchiveStructureViz: Era 1 (6), Era 2 (8), and 4 highlight specials per year (no .slice(0, 3))
      cleanup();
      render(
        <ArchiveStructureViz
          dataset={dataset}
          watchState={createEmptyWatchState()}
          onFilterByEra={vi.fn()}
          onFilterByFormat={vi.fn()}
          onFilterByYear={vi.fn()}
          onFilterByPlayableFull={vi.fn()}
          onOpenEpisode={vi.fn()}
        />
      );
      const era1CastEl = screen.getByTestId('structure-era-cast-era-1-reckless');
      for (const member of ['유재석', '박명수', '정형돈', '노홍철', '표영호', '이켠']) {
        expect(era1CastEl.textContent).toContain(member);
      }
      const era2CastEl = screen.getByTestId('structure-era-cast-era-2-unreasonable');
      for (const member of ['이윤석', '조혜련', '하하', '정준하']) {
        expect(era2CastEl.textContent).toContain(member);
      }
      const fourHighlightYear = dataset.ontology.years?.find(
        (y) => y.highlight_special_ids.length === 4
      );
      if (fourHighlightYear) {
        const yearRow = screen.getByTestId(`year-matrix-row-${fourHighlightYear.year}`);
        const highlightButtons = within(yearRow).getAllByTestId(
          new RegExp(`^year-highlight-special-${fourHighlightYear.year}-`)
        );
        expect(highlightButtons).toHaveLength(4);
      }

      // D. DetailDrawer: renders all cast_members
      cleanup();
      render(
        <DetailDrawer
          episode={richEpisode}
          dataset={dataset}
          specialEpisodes={[]}
          relatedSpecials={[]}
          ontology={dataset.ontology}
          watchState={createEmptyWatchState()}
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
      const detailCastEl = screen.getByTestId('detail-cast-members');
      expect(detailCastEl.textContent).toContain(`고정 멤버 (${richEpisode.cast_members.length}인)`);
      for (const member of richEpisode.cast_members) {
        expect(detailCastEl.textContent).toContain(member);
      }

      // E. TastePicker results: renders all cast members for top recommendation without 3-member cap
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
      for (let step = 0; step < 4; step += 1) {
        const firstOption = screen.getAllByTestId(/^taste-option-/)[0];
        fireEvent.click(firstOption);
      }
      fireEvent.click(screen.getByTestId('taste-submit-btn'));
      const rec1Cast = screen.getByTestId('taste-rec-cast-1');
      // Every recommended real episode/special has >= 4 core cast members; verify none are truncated to 3
      const renderedCastTokens = (rec1Cast.textContent ?? '')
        .replace(/^출연\s*·\s*/, '')
        .split('·')
        .map((s) => s.trim())
        .filter(Boolean);
      expect(renderedCastTokens.length).toBeGreaterThanOrEqual(4);
      expect(rec1Cast.textContent).not.toContain('...');
    });
  });

  describe('3. Co-aired special thumbnails & XAxisArchiveTimeline matrix', () => {
    it('connects co-aired entry_episode_id thumbnail for sp-hanamana-3 in SpecialThumbnailCollage', () => {
      const hana = dataset.specials.find((s) => s.special_id === 'sp-hanamana-3')!;
      expect(hana).toBeDefined();

      render(
        <OntologyExplorer
          dataset={dataset}
          watchState={createEmptyWatchState()}
          urlMode="https"
          filters={{ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', query: '하나마나 시즌3' }}
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onToggleWatched={vi.fn()}
          onToggleBookmark={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const hanaCard = screen.getByTestId('special-card-sp-hanamana-3');
      const collage = within(hanaCard).getByTestId('special-collage-sp-hanamana-3');
      const imgs = collage.querySelectorAll('img');
      expect(imgs.length).toBeGreaterThanOrEqual(1);
    });

    it('renders full 292 specials across 9 swimlanes and 616-episode barcode with era zoom & cast filtering', () => {
      const onOpenEpisode = vi.fn();
      const { container } = render(
        <XAxisArchiveTimeline
          dataset={dataset}
          watchState={createEmptyWatchState()}
          urlMode="https"
          onOpenEpisode={onOpenEpisode}
        />
      );

      const root = screen.getByTestId('xaxis-archive-timeline');
      expect(root.textContent).toContain(`전체 ${dataset.specials.length}특집 × ${dataset.episodes.length}화`);

      const specialNodes = container.querySelectorAll('[data-testid^="xaxis-special-node-"]');
      expect(specialNodes).toHaveLength(dataset.specials.length);

      const barcodeNodes = container.querySelectorAll('[data-testid^="xaxis-barcode-ep-"]');
      expect(barcodeNodes).toHaveLength(dataset.episodes.length);

      // Verify 9 core format swimlanes exist
      const lanes = container.querySelectorAll('[data-testid^="xaxis-lane-"]');
      expect(lanes).toHaveLength(9);

      // Era zoom into 1기 무모한 도전
      fireEvent.click(screen.getByTestId('xaxis-zoom-era-1-reckless'));
      expect(screen.getByTestId('xaxis-zoom-era-1-reckless').getAttribute('aria-pressed')).toBe('true');

      // Cast filter for 2005 early member 표영호
      fireEvent.click(screen.getByTestId('xaxis-member-chip-pyo_youngho'));
      expect(screen.getByTestId('xaxis-member-chip-pyo_youngho').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTestId('xaxis-special-preview-cast').textContent).toContain('표영호');

      // Reset filters
      fireEvent.click(screen.getByTestId('xaxis-reset-filters-btn'));
      expect(screen.getByTestId('xaxis-zoom-all').getAttribute('aria-pressed')).toBe('true');
    });

    it('defensively renders XAxisArchiveTimeline on tiny single-year mock data without NaN styles', () => {
      const tinyEp: Episode = {
        ...dataset.episodes[0],
        episode_id: 'mock-e001',
        global_number: 1,
        air_date: '2011-06-11',
        special_id: 'mock-sp-1',
      };
      const tinySp: Special = {
        ...dataset.specials[0],
        special_id: 'mock-sp-1',
        episode_ids: ['mock-e001'],
        episode_count: 1,
        start_date: '2011-06-11',
        end_date: '2011-06-11',
      };
      const tinyDataset: ArchiveDataset = {
        ...dataset,
        episodes: [tinyEp],
        specials: [tinySp],
      };

      const { container } = render(
        <XAxisArchiveTimeline
          dataset={tinyDataset}
          watchState={createEmptyWatchState()}
          urlMode="https"
          onOpenEpisode={vi.fn()}
        />
      );

      expect(screen.getByTestId('xaxis-archive-timeline')).toBeDefined();
      expect(container.querySelectorAll('[data-testid^="xaxis-special-node-"]')).toHaveLength(1);
      expect(container.querySelectorAll('[data-testid^="xaxis-barcode-ep-"]')).toHaveLength(1);

      const styledNodes = container.querySelectorAll('[style]');
      for (const el of styledNodes) {
        expect(el.getAttribute('style') ?? '').not.toContain('NaN');
      }
    });
  });

  describe('4. OntologyGraphView hub-node slice & neighbor jump regression', () => {
    it('jumps from sports node (sp-worldcup-2006) to hub era node (era:era-3-early-classic) without hub truncation or fallback and keeps <= 22 SVG nodes', () => {
      const { container } = render(
        <OntologyGraphView
          dataset={dataset}
          urlMode="https"
          onOpenEpisode={vi.fn()}
          onFilterByEra={vi.fn()}
        />
      );

      // Switch to sports cluster and select sp-worldcup-2006
      fireEvent.click(screen.getByTestId('graph-cluster-btn-sports'));
      const sportsNodes = container.querySelectorAll('[data-graph-node="true"]');
      expect(sportsNodes.length).toBeGreaterThan(0);
      expect(sportsNodes.length).toBeLessThanOrEqual(22);

      const worldcupNode = screen.getByTestId('graph-node-sp-worldcup-2006');
      fireEvent.click(worldcupNode);

      const inspector = screen.getByTestId('graph-node-inspector');
      expect(inspector.textContent).toContain('독일 월드컵');

      // Jump to connected era hub neighbor (era:era-3-early-classic -> '3기 초기 도약')
      const eraJumpBtn = within(inspector).getByRole('button', { name: /3기 초기 도약/ });
      fireEvent.click(eraJumpBtn);

      // Must switch to 'hub' cluster and preserve exact era:era-3-early-classic node (no fallback)
      expect(screen.getByTestId('graph-cluster-btn-hub').getAttribute('aria-pressed')).toBe('true');
      const hubNodes = container.querySelectorAll('[data-graph-node="true"]');
      expect(hubNodes.length).toBeGreaterThan(0);
      expect(hubNodes.length).toBeLessThanOrEqual(22);

      // All era hubs era-2..era-6 must remain present in hub cluster (MAX_HUB_NODES = 12)
      for (const eraHubId of [
        'era:era-2-unreasonable',
        'era:era-3-early-classic',
        'era:era-4-golden-6',
        'era:era-5-10th-anniv',
        'era:era-6-late-finale',
      ]) {
        expect(screen.getByTestId(`graph-node-${eraHubId}`)).toBeDefined();
      }

      const updatedInspector = screen.getByTestId('graph-node-inspector');
      expect(updatedInspector.textContent).toContain('방송 시대');
      expect(updatedInspector.textContent).toContain('무한도전 초기·전성기 도약');
    });
  });
});
