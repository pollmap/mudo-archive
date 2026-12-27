import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { clearDatasetCache, getEpisodeById, setDatasetForTest } from '../lib/dataLoader';
import { buildSeriesEntryUnits, getEraCastMembers, getSpecialCastMembers } from '../lib/seriesEntry';
import { getEpisodeThumbnailUrls } from '../components/ThumbnailImage';
import App from '../App';
import BrowseGridView, { DEFAULT_BROWSE_FILTERS } from '../components/BrowseGridView';
import DetailModal from '../components/DetailModal';
import InstantRandomView from '../components/InstantRandomView';
import Top10Rail from '../components/Top10Rail';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(WEB_DIR, 'public');
const PUBLIC_DATA_DIR = path.join(PUBLIC_DIR, 'data');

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

function assertNoForbiddenTerms(text: string, contextLabel: string): void {
  for (const term of FORBIDDEN_TERMS) {
    expect(text, `[${contextLabel}] Forbidden term "${term}" leaked`).not.toContain(term);
  }
}

describe('MUDOFLIX Netflix Overhaul Acceptance & Regression Suite', () => {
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
    vi.restoreAllMocks();
  });

  afterAll(() => {
    clearDatasetCache();
  });

  describe('1. Brand assets, HTML/manifest metadata, Netflix CSS tokens, and forbidden-copy purge', () => {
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

    it('verifies index.html & manifest.webmanifest preserve PWA/OG metadata with zero forbidden copy', () => {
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
      assertNoForbiddenTerms(html, 'index.html');

      const manifestRaw = fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8');
      assertNoForbiddenTerms(manifestRaw, 'manifest.webmanifest');
      const manifest = JSON.parse(manifestRaw) as {
        background_color: string;
        theme_color: string;
        start_url: string;
        scope: string;
        icons: Array<{ sizes: string; purpose?: string; src: string }>;
      };
      expect(manifest.background_color).toBe('#141414');
      expect(manifest.theme_color).toBe('#141414');
      expect(manifest.start_url).toBe('./');
      expect(manifest.scope).toBe('./');
      expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
      expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'maskable')).toBe(true);
      expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
      expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    });

    it('defines Netflix colors, GPU motion keyframes, reduced-motion, and hover-capable media rules in index.css', () => {
      const css = fs.readFileSync(path.join(WEB_DIR, 'src', 'index.css'), 'utf8');
      expect(css).toContain('#141414');
      expect(css).toContain('#181818');
      expect(css).toContain('#E50914');
      expect(css).toContain('nf-hero-enter');
      expect(css).toContain('nf-modal-in');
      expect(css).toContain('prefers-reduced-motion: reduce');
      expect(css).toContain('@media (hover: hover)');
    });
  });

  describe('2. Zero-truncation cast display & DetailModal interactive contracts', () => {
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
      expect(getSpecialCastMembers(richSpecial, dataset).length).toBeGreaterThanOrEqual(7);
    });

    it('renders full cast lists without truncation across BrowseGridView, DetailModal, and InstantRandomView', () => {
      const richEpisode = dataset.episodes.find((ep) => ep.cast_members.length >= 7)!;
      expect(richEpisode).toBeDefined();

      render(
        <BrowseGridView
          dataset={dataset}
          mode="episodes"
          filters={{ ...DEFAULT_BROWSE_FILTERS, query: richEpisode.title_ko }}
          urlMode="https"
          onFiltersChange={vi.fn()}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      const epCastEl = screen.getByTestId(`episode-cast-${richEpisode.episode_id}`);
      for (const member of richEpisode.cast_members) {
        expect(epCastEl.textContent).toContain(member);
      }

      cleanup();
      const onClose = vi.fn();
      const onSelectFilter = vi.fn();
      const richSpecial = dataset.specials.find((s) => s.special_id === richEpisode.special_id);
      render(
        <DetailModal
          episode={richEpisode}
          dataset={dataset}
          special={richSpecial}
          specialEpisodes={richSpecial ? dataset.episodes.filter((e) => e.special_id === richSpecial.special_id) : []}
          relatedSpecials={[]}
          urlMode="https"
          onClose={onClose}
          onSelectEpisode={vi.fn()}
          onSelectSpecial={vi.fn()}
          onSelectFilter={onSelectFilter}
          onOpenQueueSheet={vi.fn()}
        />
      );

      const detailCastEl = screen.getByTestId('detail-cast-members');
      for (const member of richEpisode.cast_members) {
        expect(detailCastEl.textContent).toContain(member);
      }
      assertNoForbiddenTerms(screen.getByTestId('detail-modal').textContent ?? '', 'DetailModal');

      // Escape key closes DetailModal
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);

      // Clicking a format tag calls onSelectFilter({ format })
      const firstFmt = richEpisode.ontology.format[0];
      fireEvent.click(screen.getByTestId(`detail-tag-format-${firstFmt}`));
      expect(onSelectFilter).toHaveBeenCalledWith({ format: firstFmt });

      // InstantRandomView: 1-click mood chips, full cast, no forbidden copy
      cleanup();
      render(
        <InstantRandomView
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      const rec1Cast = screen.getByTestId('random-rec-cast-1');
      const renderedCastTokens = (rec1Cast.textContent ?? '')
        .split('·')
        .map((s) => s.trim())
        .filter(Boolean);
      expect(renderedCastTokens.length).toBeGreaterThanOrEqual(4);
      expect(rec1Cast.textContent).not.toContain('...');
      assertNoForbiddenTerms(screen.getByTestId('instant-random-view').textContent ?? '', 'InstantRandomView');
    });
  });

  describe('3. Co-aired special thumbnails, Top10Rail fallback, and full App integration', () => {
    it('connects co-aired entry_episode_id thumbnail for sp-hanamana-3 in BrowseGridView TitleCard', () => {
      const hanaSpecial = dataset.specials.find((s) => s.special_id === 'sp-hanamana-3')!;
      const entryEp = getEpisodeById(hanaSpecial.entry_episode_id!, dataset)!;
      const entryThumbUrl = getEpisodeThumbnailUrls(entryEp).thumbnailUrl;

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

      const hanaCard = screen.getByTestId('title-card-sp-hanamana-3');
      const imgs = Array.from(hanaCard.querySelectorAll('img'));
      expect(imgs.length).toBeGreaterThanOrEqual(1);
      if (entryThumbUrl) {
        expect(imgs.some((img) => img.src === entryThumbUrl)).toBe(true);
      }
    });

    it('renders Top10Rail cleanly even on small datasets', () => {
      const fewUnits = buildSeriesEntryUnits(dataset).slice(0, 3);
      render(
        <Top10Rail
          title="오늘의 무도 TOP 10"
          items={fewUnits}
          dataset={dataset}
          urlMode="https"
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
      expect(screen.getByTestId('top10-rail')).toBeDefined();
      expect(screen.getAllByTestId(/^top10-item-/)).toHaveLength(3);
    });

    it('mounts App with Netflix 4-tab layout, search transition, DetailModal, YouTubeGuideModal, and zero forbidden terms', async () => {
      clearDatasetCache();
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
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
        const url = String(input);
        const fileName = url.split('/').pop() ?? '';
        return new Response(JSON.stringify(fileMap[fileName]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const { container } = render(<App />);
      await waitFor(() => {
        expect(screen.getByTestId('hero-billboard')).toBeDefined();
      });

      expect(screen.getByTestId('netflix-header')).toBeDefined();
      expect(screen.getByTestId('top10-rail')).toBeDefined();
      expect(screen.getAllByTestId(/^top10-item-/)).toHaveLength(10);
      expect(screen.getByTestId('rail-chase')).toBeDefined();
      expect(screen.getByTestId('rail-meal')).toBeDefined();
      assertNoForbiddenTerms(container.textContent ?? '', 'App-home');

      // Typing in header search transitions from home -> specials + shows cross-tab switcher chip
      fireEvent.click(screen.getByTestId('header-search-toggle'));
      fireEvent.change(screen.getByTestId('header-search-input'), {
        target: { value: '무한상사' },
      });
      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      expect(screen.getByTestId('cross-tab-switch-episodes').textContent).toContain('전체 회차에서도');
      assertNoForbiddenTerms(container.textContent ?? '', 'App-search-specials');

      // Cross-tab switcher jumps to episodes tab with matching search results
      fireEvent.click(screen.getByTestId('cross-tab-switch-episodes'));
      expect(screen.getByTestId('browse-episodes-list')).toBeDefined();
      expect(screen.getByTestId('cross-tab-switch-specials').textContent).toContain('특집에서도');

      // Searching a single-episode special auto-falls back from multi -> all in specials tab
      fireEvent.change(screen.getByTestId('header-search-input'), {
        target: { value: '빨간 하이힐' },
      });
      fireEvent.click(screen.getByTestId('nav-tab-specials'));
      expect(screen.getByTestId('special-scope-all').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTestId('browse-specials-list').textContent).toContain('빨간 하이힐');

      // Clearing search stays on specials and restores multi default
      fireEvent.click(screen.getByTestId('header-search-clear'));
      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');

      // Cross-tab filter isolation: picking 2018 in episodes does not leak into specials
      fireEvent.click(screen.getByTestId('nav-tab-episodes'));
      expect(screen.getByTestId('browse-episodes-list')).toBeDefined();
      fireEvent.click(screen.getByTestId('browse-year-bar-2018'));
      expect(screen.getByTestId('browse-grid-view').textContent).toContain('12개');
      fireEvent.click(screen.getByTestId('nav-tab-specials'));
      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      expect(screen.getByTestId('browse-grid-view').textContent).not.toContain('12개');
      assertNoForbiddenTerms(container.textContent ?? '', 'App-specials-isolated');

      // Return home -> click rail-long-travel-see-all -> includes both long_project and travel_variety
      fireEvent.click(screen.getByTestId('nav-tab-home'));
      fireEvent.click(screen.getByTestId('rail-long-travel-see-all'));
      expect(screen.getByTestId('browse-specials-list')).toBeDefined();
      expect(screen.getByTestId('active-format-filter-badge').textContent).toContain('장기 도전 · 해외 특집');

      // Switch to random tab
      fireEvent.click(screen.getByTestId('nav-tab-random'));
      expect(screen.getByTestId('instant-random-view')).toBeDefined();
      assertNoForbiddenTerms(container.textContent ?? '', 'App-random');

      // Open YouTubeGuideModal & verify zero forbidden terms
      fireEvent.click(screen.getByTestId('open-youtube-guide-btn'));
      expect(screen.getByTestId('youtube-guide-modal')).toBeDefined();
      assertNoForbiddenTerms(screen.getByTestId('youtube-guide-modal').textContent ?? '', 'App-YouTubeGuideModal');
      fireEvent.click(screen.getByTestId('close-youtube-guide-btn'));

      // Header shuffle returns to home
      fireEvent.click(screen.getByTestId('header-shuffle-btn'));
      expect(screen.getByTestId('hero-billboard')).toBeDefined();
    });
  });
});
