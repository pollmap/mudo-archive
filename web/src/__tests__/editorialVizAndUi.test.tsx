import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode } from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import App from '../App';
import ArchiveAtlasSection from '../components/ArchiveAtlasSection';
import BrowseGridView, { DEFAULT_BROWSE_FILTERS } from '../components/BrowseGridView';
import BrowseTimelineStrip from '../components/BrowseTimelineStrip';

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

function loadRealDataset(): ArchiveDataset {
  const dataDir = path.resolve(__dirname, '../../../data');
  return {
    eras: JSON.parse(fs.readFileSync(path.join(dataDir, 'eras.json'), 'utf8')),
    ontology: JSON.parse(fs.readFileSync(path.join(dataDir, 'ontology.json'), 'utf8')),
    specials: JSON.parse(fs.readFileSync(path.join(dataDir, 'specials.json'), 'utf8')),
    episodes: JSON.parse(fs.readFileSync(path.join(dataDir, 'episodes.json'), 'utf8')),
    youtubeCatalog: JSON.parse(fs.readFileSync(path.join(dataDir, 'youtube_catalog.json'), 'utf8')),
    playlists: JSON.parse(fs.readFileSync(path.join(dataDir, 'playlists.json'), 'utf8')),
    coverageReport: JSON.parse(fs.readFileSync(path.join(dataDir, 'coverage_report.json'), 'utf8')),
  };
}

function assertNoForbiddenTerms(text: string, label: string): void {
  for (const term of FORBIDDEN_TERMS) {
    expect(text, `[${label}] Forbidden term "${term}" leaked`).not.toContain(term);
  }
}

describe('M3 Editorial Visualizations & Full App Integration', () => {
  afterEach(() => {
    cleanup();
    clearDatasetCache();
    vi.restoreAllMocks();
  });

  it('ArchiveAtlasSection renders 616 matrix cells, toggles format/status, updates inspector & lineage detail, and filters by year', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const onOpenDetail = vi.fn();
    const onOpenQueueSheet = vi.fn();
    const onSelectYearFilter = vi.fn();

    const { container } = render(
      <ArchiveAtlasSection
        dataset={dataset}
        urlMode="https"
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        onSelectYearFilter={onSelectYearFilter}
      />
    );

    const section = screen.getByTestId('archive-atlas-section');
    assertNoForbiddenTerms(section.textContent ?? '', 'ArchiveAtlasSection');

    // 616 episode cells & 14 year headers (2005-2018)
    expect(container.querySelectorAll('[data-testid^="atlas-cell-"]')).toHaveLength(616);
    expect(container.querySelectorAll('[data-testid^="atlas-year-header-"]')).toHaveLength(14);

    // Pinned inspector is populated on mount (sp-money-bag entry episode)
    const inspector = screen.getByTestId('atlas-episode-inspector');
    expect(inspector.textContent).toContain('돈 가방을 갖고 튀어라');

    // Clicking a different matrix cell updates inspector immediately
    const targetEp = dataset.episodes.find((ep) => ep.global_number === 300) as Episode;
    expect(targetEp).toBeDefined();
    fireEvent.click(screen.getByTestId(`atlas-cell-${targetEp.episode_id}`));
    expect(inspector.textContent).toContain(`통산 ${targetEp.global_number}화`);
    expect(inspector.textContent).toContain(targetEp.title_ko);

    // Inspector detail CTA opens that episode
    fireEvent.click(screen.getByTestId('atlas-inspector-detail-btn'));
    expect(onOpenDetail).toHaveBeenCalledWith(targetEp);

    // Mode toggle switches cleanly between format & status
    const formatBtn = screen.getByTestId('atlas-matrix-mode-format');
    const statusBtn = screen.getByTestId('atlas-matrix-mode-status');
    expect(formatBtn.getAttribute('aria-pressed')).toBe('true');
    expect(statusBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(statusBtn);
    expect(statusBtn.getAttribute('aria-pressed')).toBe('true');
    expect(formatBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('atlas-broadcast-matrix').textContent).toContain('미업로드');

    fireEvent.click(formatBtn);
    expect(formatBtn.getAttribute('aria-pressed')).toBe('true');

    // 4 signature lineage tracks & milestone selection updates detail strip
    expect(container.querySelectorAll('[data-testid^="atlas-lineage-track-"]')).toHaveLength(4);
    const totogaSp = dataset.specials.find((sp) => sp.special_id === 'sp-totoga-1')!;
    fireEvent.click(screen.getByTestId('atlas-lineage-node-sp-totoga-1'));
    expect(screen.getByTestId('atlas-lineage-detail').textContent).toContain(totogaSp.title_ko);

    // Clicking year header invokes onSelectYearFilter
    fireEvent.click(screen.getByTestId('atlas-year-header-2012'));
    expect(onSelectYearFilter).toHaveBeenCalledWith(2012);
  });

  it('BrowseTimelineStrip toggles 2005-2018 years and clears conflicting eraId inside BrowseGridView', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const onSelectYear = vi.fn();
    const { container } = render(
      <BrowseTimelineStrip dataset={dataset} selectedYear={null} onSelectYear={onSelectYear} />
    );

    expect(screen.getByTestId('browse-timeline-strip')).toBeDefined();
    expect(container.querySelectorAll('[data-testid^="browse-year-bar-"]')).toHaveLength(14);

    fireEvent.click(screen.getByTestId('browse-year-bar-2012'));
    expect(onSelectYear).toHaveBeenCalledWith(2012);

    // Clicking active year clears back to null
    cleanup();
    const onSelectYear2 = vi.fn();
    render(
      <BrowseTimelineStrip dataset={dataset} selectedYear={2012} onSelectYear={onSelectYear2} />
    );
    expect(screen.getByTestId('browse-timeline-strip').textContent).toContain('2012년 28화');
    fireEvent.click(screen.getByTestId('browse-year-bar-2012'));
    expect(onSelectYear2).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByTestId('browse-timeline-clear'));
    expect(onSelectYear2).toHaveBeenCalledWith(null);

    // Inside BrowseGridView: selecting a year from strip clears conflicting eraId
    cleanup();
    const onFiltersChange = vi.fn();
    render(
      <BrowseGridView
        dataset={dataset}
        mode="episodes"
        filters={{ ...DEFAULT_BROWSE_FILTERS, eraId: 'era-3-early-classic' }}
        urlMode="https"
        onFiltersChange={onFiltersChange}
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('browse-year-bar-2012'));
    expect(onFiltersChange).toHaveBeenCalledWith({
      ...DEFAULT_BROWSE_FILTERS,
      year: 2012,
      eraId: '',
    });
  });

  it('BrowseGridView differentiates specials (arc cards + lineage segments, no timeline strip) vs episodes (timeline strip + 6-era pills + schedule rows)', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const onOpenSpecialDetail = vi.fn();
    // Specials mode: default multi scope, lineage segments, NO browse-timeline-strip, clickable episode arc chip
    render(
      <BrowseGridView
        dataset={dataset}
        mode="specials"
        filters={{ ...DEFAULT_BROWSE_FILTERS, query: '무한상사' }}
        urlMode="https"
        onFiltersChange={vi.fn()}
        onOpenDetail={onOpenSpecialDetail}
        onOpenQueueSheet={vi.fn()}
      />
    );

    expect(screen.queryByTestId('browse-timeline-strip')).toBeNull();
    expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('special-lineage-chase')).toBeDefined();

    const specialsList = screen.getByTestId('browse-specials-list');
    const firstCardTitle = specialsList.querySelector('article h3')?.textContent ?? '';
    expect(firstCardTitle).toContain('무한상사');

    // Click 2화 step chip inside the first multi-episode series card -> opens that episode
    const stepBtn = specialsList.querySelector('article button[aria-label*="2화"]') as HTMLButtonElement | null;
    expect(stepBtn).not.toBeNull();
    fireEvent.click(stepBtn!);
    expect(onOpenSpecialDetail).toHaveBeenCalledTimes(1);

    // Episodes mode: browse-timeline-strip + 6-era pills + horizontal EpisodeGuideRow with full cast & safe play link
    cleanup();
    const richEpisode = dataset.episodes.find(
      (ep) =>
        ep.cast_members.length >= 6 &&
        Boolean(ep.youtube.special_playlist_id) &&
        !ep.youtube.episode_playlist_id &&
        ep.youtube.parts.length === 1
    ) ?? dataset.episodes.find((ep) => ep.cast_members.length >= 6 && ep.youtube.parts.length > 0)!;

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

    expect(screen.getByTestId('browse-timeline-strip')).toBeDefined();
    expect(screen.getByTestId('episode-era-pill-era-4-golden-6')).toBeDefined();
    expect(screen.getByTestId(`episode-card-${richEpisode.episode_id}`)).toBeDefined();
    expect(screen.getByTestId(`detail-btn-${richEpisode.episode_id}`)).toBeDefined();
    const castEl = screen.getByTestId(`episode-cast-${richEpisode.episode_id}`);
    for (const member of richEpisode.cast_members) {
      expect(castEl.textContent).toContain(member);
    }

    const playEl = screen.getByTestId(`episode-play-${richEpisode.episode_id}`);
    expect(playEl.className).toContain('min-w-0');
    if (playEl instanceof HTMLAnchorElement && richEpisode.youtube.special_playlist_id) {
      expect(playEl.href).not.toContain(richEpisode.youtube.special_playlist_id);
    }
  });

  it('App integrates HeroBillboard, Top10Rail, and ArchiveAtlasSection and navigates from atlas year header to filtered episodes tab', async () => {
    const dataset = loadRealDataset();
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
    await waitFor(
      () => {
        expect(screen.getByTestId('hero-billboard')).toBeDefined();
      },
      { timeout: 5000 }
    );

    expect(screen.getByTestId('top10-rail')).toBeDefined();
    expect(screen.getByTestId('archive-atlas-section')).toBeDefined();
    assertNoForbiddenTerms(container.textContent ?? '', 'App-home-with-atlas');

    // Click 2012 year header in ArchiveAtlasSection -> navigates to episodes tab filtered to 2012 (28화)
    fireEvent.click(screen.getByTestId('atlas-year-header-2012'));
    expect(screen.getByTestId('browse-episodes-list')).toBeDefined();
    expect(screen.getByTestId('browse-grid-view').textContent).toContain('28개');
    expect(screen.getByTestId('browse-timeline-strip').textContent).toContain('2012년 28화');
    assertNoForbiddenTerms(container.textContent ?? '', 'App-atlas-year-episodes');
  });
});
