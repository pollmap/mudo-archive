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
import App from '../App';
import ArchiveAtlasSection from '../components/ArchiveAtlasSection';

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

describe('ArchiveAtlasSection 4-Module Editorial Visualization Suite', () => {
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

  it('removes GeoFilmingAtlas completely, renumbers 01-04 chapters, and syncs active chapter safely', () => {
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
    const text = atlas.textContent ?? '';

    expect(screen.queryByTestId('atlas-geo-map')).toBeNull();
    expect(container.querySelector('#atlas-sec-geo')).toBeNull();
    expect(text).not.toContain('촬영지');
    expect(text).not.toContain('지도');
    expect(text).not.toContain('다섯 가지');
    expect(text).not.toContain('2008년 51화의 정점');
    expect(text).not.toContain('종영 563화');
    expect(text).not.toContain('ITEMS');

    // 01-04 chapter jump nav
    const nav = within(atlas).getByRole('navigation', { name: '아틀라스 장 이동' });
    const navButtons = within(nav).getAllByRole('button');
    expect(navButtons).toHaveLength(4);
    expect(navButtons.map((b) => b.textContent)).toEqual([
      '0113년 흐름 · 매트릭스',
      '02DNA 레이더',
      '034차원 탐색기',
      '04연작 계보 · 스틸',
    ]);
    // 01 starts active
    expect(navButtons[0].className).toContain('bg-[#F5F2EB]');

    // Verify section anchors exist
    expect(container.querySelector('#atlas-sec-stream')).not.toBeNull();
    expect(container.querySelector('#atlas-sec-radar')).not.toBeNull();
    expect(container.querySelector('#atlas-sec-explorer')).not.toBeNull();
    expect(container.querySelector('#atlas-sec-lineage')).not.toBeNull();
  });

  it('supports interactive controls across all 4 modules (01 Stream+Matrix, 02 DNA Radar, 03 Archive Distribution, 04 Lineage+Film Contact Sheet) with zero FORBIDDEN_TERMS', () => {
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

    const atlas = screen.getByTestId('archive-atlas-section');
    assertNoForbiddenTerms(atlas.textContent ?? '', 'Atlas-initial');

    // 01: TemporalStreamMatrix (factual callouts, interactive genre legend, coverage toggle, 616 cells, episode stepper)
    const streamGraph = screen.getByTestId('atlas-streamgraph');
    expect(streamGraph.textContent).toContain('01 · TEMPORAL STREAM · 2005–2018');
    expect(streamGraph.textContent).toContain('2011·2016년 53화의 최다 방영');
    expect(streamGraph.textContent).toContain('2011 53화 정점');
    expect(streamGraph.textContent).toContain('2012 파업 28화');
    expect(streamGraph.textContent).toContain('2018 종영 12화');

    // Interactive genre legend focus
    const chaseLegendBtn = within(streamGraph).getByRole('button', { name: '추격전' });
    fireEvent.click(chaseLegendBtn);
    expect(chaseLegendBtn.getAttribute('aria-pressed')).toBe('true');
    expect(within(streamGraph).getByRole('button', { name: '전체 해제' })).toBeDefined();
    fireEvent.click(chaseLegendBtn);
    expect(chaseLegendBtn.getAttribute('aria-pressed')).toBe('false');

    const coverageBtn = within(streamGraph).getByRole('button', { name: '방영·완편 추이' });
    const genreBtn = within(streamGraph).getByRole('button', { name: '장르 흐름' });
    fireEvent.click(coverageBtn);
    expect(coverageBtn.getAttribute('aria-pressed')).toBe('true');
    expect(streamGraph.textContent).toContain('YouTube 원본 완편·재생 가능 회차');

    fireEvent.click(within(streamGraph).getByRole('button', { name: /2012년 방영 28화/ }));
    expect(streamGraph.textContent).toContain('2012년');
    expect(streamGraph.textContent).toContain('총 28화');

    fireEvent.click(genreBtn);
    expect(genreBtn.getAttribute('aria-pressed')).toBe('true');

    expect(container.querySelectorAll('[data-testid^="atlas-cell-"]')).toHaveLength(616);
    expect(container.querySelectorAll('[data-testid^="atlas-year-header-"]')).toHaveLength(14);

    // Inspector prev/next episode stepper + part count + synopsis
    const inspector = screen.getByTestId('atlas-episode-inspector');
    const initialTitle = inspector.querySelector('p.font-extrabold')?.textContent;
    fireEvent.click(within(inspector).getByRole('button', { name: /다음 화/ }));
    const nextTitle = inspector.querySelector('p.font-extrabold')?.textContent;
    expect(nextTitle).not.toBe(initialTitle);
    fireEvent.click(within(inspector).getByRole('button', { name: /이전 화/ }));
    expect(inspector.querySelector('p.font-extrabold')?.textContent).toBe(initialTitle);

    // 02: DnaRadarViz (12 flagship specials, vertex labels, delta vs archive average)
    const radar = screen.getByTestId('atlas-dna-radar');
    expect(radar.textContent).toContain('02 · CONTENT DNA RADAR · 6 AXES');
    expect(radar.textContent).toContain('전체 평균 대비');

    const erasModeBtn = within(radar).getByTestId('atlas-radar-mode-eras');
    const specialsModeBtn = within(radar).getByTestId('atlas-radar-mode-specials');
    expect(erasModeBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(specialsModeBtn);
    expect(specialsModeBtn.getAttribute('aria-pressed')).toBe('true');
    // 12 flagship special pills available
    expect(within(radar).getByRole('button', { name: /무도 공개수배/ })).toBeDefined();
    expect(within(radar).getByRole('button', { name: /배달의 무도/ })).toBeDefined();
    expect(within(radar).getByRole('button', { name: /선택 2014/ })).toBeDefined();

    const totogaPill = within(radar).getByRole('button', { name: /토요일! 토요일은 가수다/ });
    fireEvent.click(totogaPill);
    expect(radar.textContent).toContain('토요일! 토요일은 가수다');
    expect(radar.textContent).toContain('1화부터 바로 재생');

    fireEvent.click(erasModeBtn);
    expect(erasModeBtn.getAttribute('aria-pressed')).toBe('true');

    // 03: MultidimExplorerViz (Korean units, crosshair tags, non-overlapping axis ticks, same-year stepper)
    const explorer = screen.getByTestId('atlas-4d-explorer');
    expect(explorer.textContent).toContain('03 · ARCHIVE DISTRIBUTION · 292편');
    expect(explorer.textContent).toContain('가로축:');
    expect(explorer.textContent).toContain('세로축:');
    assertNoForbiddenTerms(explorer.textContent ?? '', 'Viz3-initial');

    // Initial selection is sp-money-bag (2008-06-21): nearby 2008 X-tick & 150분 Y-tick must be hidden (opacity=0)
    const explorerSvgTexts = Array.from(explorer.querySelectorAll('svg text'));
    const tick150 = explorerSvgTexts.find((el) => el.textContent === '150분');
    const tick2008 = explorerSvgTexts.find((el) => el.textContent === '2008');
    expect(tick150?.getAttribute('opacity')).toBe('0');
    expect(tick2008?.getAttribute('opacity')).toBe('0');

    fireEvent.click(within(explorer).getByRole('button', { name: '특집 화수' }));
    expect(explorer.textContent).toContain('특집 화수(제곱근 척도)');

    fireEvent.click(within(explorer).getByRole('button', { name: '몰입 강도' }));
    expect(explorer.textContent).toContain('몰입 강도 지수');

    fireEvent.click(within(explorer).getByRole('button', { name: '실제 분량(분)' }));
    fireEvent.click(within(explorer).getByTestId('atlas-4d-bubble-sp-totoga-1'));
    expect(explorer.textContent).toContain('토요일! 토요일은 가수다');

    // Stepper in inspector
    const nextPeerBtn = within(explorer).getByRole('button', { name: /다음 같은 연도/ });
    expect(nextPeerBtn).toBeDefined();

    fireEvent.click(within(explorer).getByRole('button', { name: /전 회차 616화/ }));
    expect(explorer.textContent).toContain('03 · ARCHIVE DISTRIBUTION · 616화');
    expect(explorer.textContent).not.toContain('ITEMS');
    assertNoForbiddenTerms(explorer.textContent ?? '', 'Viz3-episodes-mode');

    fireEvent.click(within(explorer).getByRole('button', { name: /특집 292편/ }));

    // 04: LineageContactAtlas (4 tracks, sibling callout outside node button, mobile snap rail, 35mm film strip)
    const lineageTracks = screen.getByTestId('atlas-lineage-tracks');
    expect(lineageTracks.textContent).toContain('04 · SIGNATURE LINEAGES & CONTACT SHEET');
    expect(lineageTracks.querySelectorAll('[data-testid^="atlas-lineage-track-"]')).toHaveLength(4);

    const totogaNode = within(lineageTracks).getByTestId('atlas-lineage-node-sp-totoga-1');
    fireEvent.click(totogaNode);
    expect(within(lineageTracks).getByTestId('atlas-lineage-detail').textContent).toContain(
      '토요일! 토요일은 가수다'
    );
    // Sibling callout must live outside the <button> node so button bounding box stays compact
    const calloutBadge = within(lineageTracks).getByTestId('atlas-lineage-callout-sp-totoga-1');
    expect(totogaNode.contains(calloutBadge)).toBe(false);
    expect(totogaNode.parentElement?.contains(calloutBadge)).toBe(true);
    expect(calloutBadge.className).toContain('pointer-events-none');
    expect(calloutBadge.textContent).toContain('토요일! 토요일은 가수다');

    const contactSheet = screen.getByTestId('atlas-contact-sheet');
    const era4Btn = within(contactSheet).getByRole('button', { name: '4기 황금기' });
    fireEvent.click(era4Btn);
    expect(era4Btn.getAttribute('aria-pressed')).toBe('true');
    const contactCards = contactSheet.querySelectorAll('article');
    expect(contactCards.length).toBeGreaterThanOrEqual(4);
    expect(contactCards.length).toBeLessThanOrEqual(12);
    expect(contactSheet.textContent).toContain('#01');
    expect(contactSheet.querySelectorAll('a[href*="youtube.com"]').length).toBeGreaterThanOrEqual(1);

    const allTabBtn = within(contactSheet).getByRole('button', { name: '전체' });
    fireEvent.click(allTabBtn);
    expect(allTabBtn.getAttribute('aria-pressed')).toBe('true');

    // Full atlas forbidden term scan after all state transitions
    assertNoForbiddenTerms(atlas.textContent ?? '', 'Atlas-after-all-interactions');
  });

  it('renders full App across tabs with zero FORBIDDEN_TERMS', async () => {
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
      const fileName = String(input).split('/').pop() ?? '';
      return new Response(JSON.stringify(fileMap[fileName]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { container } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('hero-billboard')).toBeDefined();
    });

    assertNoForbiddenTerms(container.textContent ?? '', 'App-home');

    for (const tabTestId of ['nav-tab-specials', 'nav-tab-episodes', 'nav-tab-random'] as const) {
      fireEvent.click(screen.getByTestId(tabTestId));
      assertNoForbiddenTerms(container.textContent ?? '', `App-${tabTestId}`);
    }
  });
});
