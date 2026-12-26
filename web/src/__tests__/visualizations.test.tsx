import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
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
import { clearDatasetCache, getEntryEpisodeForSpecial, setDatasetForTest } from '../lib/dataLoader';
import { createEmptyWatchState, toggleEpisodeWatched } from '../lib/watchStore';
import SpecialArcVisualizer from '../components/SpecialArcVisualizer';
import ArchiveStructureViz from '../components/ArchiveStructureViz';
import OntologyGraphView from '../components/OntologyGraphView';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DATA_DIR = path.resolve(__dirname, '../../../web/public/data');

function readPublicJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename), 'utf8')) as T;
}

describe('Black-box Visualizations Acceptance Suite (real production JSON)', () => {
  let dataset: ArchiveDataset;
  let epById: Map<string, Episode>;
  let spById: Map<string, Special>;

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
    epById = new Map(dataset.episodes.map((e) => [e.episode_id, e]));
    spById = new Map(dataset.specials.map((s) => [s.special_id, s]));
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(() => {
    clearDatasetCache();
  });

  it('SpecialArcVisualizer renders co-aired Part 1 timeline, sub-arc chapters, watch completion, and lineage Part 1 jumps', () => {
    // 1) Co-aired special (sp-hanamana-3 -> entry ic-s03-e268 + ic-s03-e269)
    const hanaSp = spById.get('sp-hanamana-3')!;
    const onSelectEpisode = vi.fn();
    const onSelectSpecial = vi.fn();

    const { container, rerender } = render(
      <SpecialArcVisualizer
        special={hanaSp}
        dataset={dataset}
        watchState={createEmptyWatchState()}
        activeEpisodeId="ic-s03-e268"
        onSelectEpisode={onSelectEpisode}
        onSelectSpecial={onSelectSpecial}
      />
    );

    expect(container.textContent).toContain('1~2화 타임라인');
    expect(container.textContent).toContain('0/2화 완료');
    const entryNode = container.querySelector('[data-testid="arc-node-ic-s03-e268"]')!;
    expect(entryNode).not.toBeNull();
    expect(entryNode.textContent).toContain('1화');
    expect(entryNode.textContent).toContain('동시방영 1화');
    expect(entryNode.getAttribute('aria-current')).toBe('step');

    fireEvent.click(entryNode);
    expect(onSelectEpisode).toHaveBeenCalledWith(epById.get('ic-s03-e268'));

    // Lineage chain must exist and trigger jump
    const lineageBox = container.querySelector('[data-testid="special-lineage-sp-hanamana-3"]')!;
    expect(lineageBox).not.toBeNull();
    const lineageButtons = lineageBox.querySelectorAll('button[data-testid^="lineage-link-"]');
    expect(lineageButtons.length).toBeGreaterThan(0);
    fireEvent.click(lineageButtons[0]);
    expect(onSelectSpecial).toHaveBeenCalledTimes(1);

    // When onSelectSpecial is omitted, clicking lineage falls back to onSelectEpisode with target's Part 1
    const fallbackEpSpy = vi.fn();
    rerender(
      <SpecialArcVisualizer
        special={hanaSp}
        dataset={dataset}
        watchState={createEmptyWatchState()}
        onSelectEpisode={fallbackEpSpy}
      />
    );
    const firstLineageBtn = container.querySelector('button[data-testid^="lineage-link-"]')!;
    const targetSpId = firstLineageBtn.getAttribute('data-testid')!.replace('lineage-link-', '');
    const targetPart1 = getEntryEpisodeForSpecial(spById.get(targetSpId)!, dataset);
    fireEvent.click(firstLineageBtn);
    expect(fallbackEpSpy).toHaveBeenCalledWith(targetPart1);

    // 2) Seasonal special with sub_arc_chapters (sp-s01-reckless-challenge, 27 eps)
    const recklessSp = spById.get('sp-s01-reckless-challenge')!;
    expect(recklessSp.sub_arc_chapters && recklessSp.sub_arc_chapters.length).toBeGreaterThan(0);
    const watchedOne = toggleEpisodeWatched(createEmptyWatchState(), epById.get('ic-s01-e001')!, true);

    rerender(
      <SpecialArcVisualizer
        special={recklessSp}
        dataset={dataset}
        watchState={watchedOne}
        onSelectEpisode={onSelectEpisode}
      />
    );

    expect(container.textContent).toContain('1~27화 타임라인');
    expect(container.textContent).toContain('1/27화 완료');
    expect(container.querySelectorAll('button[data-testid^="arc-node-"]')).toHaveLength(27);

    const firstChapter = recklessSp.sub_arc_chapters![0];
    const chapterBtn = container.querySelector(
      `[data-testid="sub-chapter-btn-${firstChapter.chapter_id}"]`
    )!;
    fireEvent.click(chapterBtn);
    expect(container.querySelectorAll('button[data-testid^="arc-node-"]')).toHaveLength(
      firstChapter.episode_ids.length
    );
    expect(container.textContent).toContain(firstChapter.summary_ko);
  });

  it('ArchiveStructureViz renders 616-episode breakdown, 2005–2018 14-year matrix, watch overlay, and interactive filters', () => {
    const onFilterByEra = vi.fn();
    const onFilterByFormat = vi.fn();
    const onFilterByYear = vi.fn();
    const onFilterByPlayableFull = vi.fn();
    const onOpenEpisode = vi.fn();

    const ep2011 = dataset.episodes.find((e) => e.air_date.startsWith('2011-'))!;
    const watchState = toggleEpisodeWatched(createEmptyWatchState(), ep2011, true);

    const { container } = render(
      <ArchiveStructureViz
        dataset={dataset}
        watchState={watchState}
        onFilterByEra={onFilterByEra}
        onFilterByFormat={onFilterByFormat}
        onFilterByYear={onFilterByYear}
        onFilterByPlayableFull={onFilterByPlayableFull}
        onOpenEpisode={onOpenEpisode}
      />
    );

    expect(container.textContent).toContain('전체 616화 아카이브 구조');
    expect(container.textContent).toContain('14개년');

    const status = dataset.coverageReport.status_counts;
    expect(container.textContent).toContain(`${status.full_available}화`);
    expect(container.textContent).toContain(`${status.segmented_only}화`);
    expect(container.textContent).toContain(`${status.partial_available}화`);
    expect(container.textContent).toContain(`${status.unavailable_on_youtube}화`);

    // Verify all 14 yearly rows from 2005 to 2018
    for (let y = 2005; y <= 2018; y += 1) {
      expect(
        container.querySelector(`[data-testid="year-matrix-row-${y}"]`),
        `Missing year row ${y}`
      ).not.toBeNull();
    }

    const row2011 = container.querySelector('[data-testid="year-matrix-row-2011"]')!;
    expect(row2011.textContent).toContain('시청 1/');
    // Ensure ALL cast members are displayed without 3-member truncation
    const cast2006 = container.querySelector('[data-testid="year-cast-full-2006"]')!;
    expect(cast2006).not.toBeNull();
    for (const member of ['유재석', '박명수', '정형돈', '노홍철', '하하', '정준하']) {
      expect(cast2006.textContent).toContain(member);
    }
    const cast2011 = container.querySelector('[data-testid="year-cast-full-2011"]')!;
    for (const member of ['유재석', '박명수', '정준하', '정형돈', '노홍철', '하하', '길']) {
      expect(cast2011.textContent).toContain(member);
    }
    // Ensure 11-member cast tenure timeline and all 9 formats are rendered
    expect(container.querySelector('[data-testid="cast-tenure-timeline"]')).not.toBeNull();
    expect(container.querySelectorAll('button[data-testid^="structure-format-bar-"]').length).toBe(9);

    fireEvent.click(container.querySelector('[data-testid="structure-filter-full-btn"]')!);
    expect(onFilterByPlayableFull).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('[data-testid="structure-era-bar-era-4-golden-6"]')!);
    expect(onFilterByEra).toHaveBeenCalledWith('era-4-golden-6');

    const firstFormatBar = container.querySelector('button[data-testid^="structure-format-bar-"]')!;
    expect(firstFormatBar).not.toBeNull();
    const expectedFmtId = firstFormatBar
      .getAttribute('data-testid')!
      .replace('structure-format-bar-', '');
    fireEvent.click(firstFormatBar);
    expect(onFilterByFormat).toHaveBeenCalledWith(expectedFmtId);

    fireEvent.click(container.querySelector('[data-testid="year-matrix-filter-2011"]')!);
    expect(onFilterByYear).toHaveBeenCalledWith(2011);

    // Flagship special pill jumps to Part 1 (entryEpisode)
    const highlightBtn = row2011.querySelector('button[data-testid^="year-highlight-special-2011-"]')!;
    expect(highlightBtn).not.toBeNull();
    const targetSpId = highlightBtn
      .getAttribute('data-testid')!
      .replace('year-highlight-special-2011-', '');
    const expectedEntry = getEntryEpisodeForSpecial(spById.get(targetSpId)!, dataset);
    fireEvent.click(highlightBtn);
    expect(onOpenEpisode).toHaveBeenCalledWith(expectedEntry);
  });

  it('OntologyGraphView bounds SVG nodes <= 22 across clusters, supports zoom/slice controls, and inspects nodes with Part 1 launch', () => {
    const onOpenEpisode = vi.fn();
    const { container } = render(
      <OntologyGraphView
        dataset={dataset}
        urlMode="https"
        onOpenEpisode={onOpenEpisode}
      />
    );

    const svg = container.querySelector('[data-testid="ontology-graph-svg"]') as SVGSVGElement;
    expect(svg).not.toBeNull();
    expect(svg.style.touchAction).toBe('none');
    // Chronological X-axis (2005..2018) and synced 11-member tenure strip
    expect(svg.textContent).toContain('2005');
    expect(svg.textContent).toContain('2011');
    expect(svg.textContent).toContain('2018');
    expect(container.querySelectorAll('[data-testid^="graph-member-tenure-"]').length).toBe(11);

    // Switch across every cluster button and assert visible SVG nodes are strictly <= 22 (and >= 1)
    const clusterButtons = Array.from(
      container.querySelectorAll('button[data-testid^="graph-cluster-btn-"]')
    );
    expect(clusterButtons.length).toBeGreaterThanOrEqual(5);

    for (const btn of clusterButtons) {
      fireEvent.click(btn);
      const nodes = container.querySelectorAll('[data-graph-node="true"]');
      expect(nodes.length).toBeGreaterThan(0);
      expect(nodes.length).toBeLessThanOrEqual(22);

      // If slice pagination exists, verify next slice also stays <= 22
      const nextSliceBtn = container.querySelector('[data-testid="graph-next-slice-btn"]');
      if (nextSliceBtn) {
        fireEvent.click(nextSliceBtn);
        const slicedNodes = container.querySelectorAll('[data-graph-node="true"]');
        expect(slicedNodes.length).toBeGreaterThan(0);
        expect(slicedNodes.length).toBeLessThanOrEqual(22);
      }
    }

    // Return to chase cluster, test zoom controls, and tap a special node
    fireEvent.click(container.querySelector('[data-testid="graph-cluster-btn-chase"]')!);
    fireEvent.click(container.querySelector('[data-testid="graph-zoom-in-btn"]')!);
    expect(svg.querySelector('g')!.getAttribute('transform')).toContain('scale(1.25)');
    fireEvent.click(container.querySelector('[data-testid="graph-zoom-reset-btn"]')!);
    expect(svg.querySelector('g')!.getAttribute('transform')).toContain('scale(1)');

    const specialGraphNode = Array.from(container.querySelectorAll('[data-graph-node="true"]')).find(
      (el) => {
        const testId = el.getAttribute('data-testid')?.replace('graph-node-', '') ?? '';
        return spById.has(testId);
      }
    )!;
    expect(specialGraphNode).toBeDefined();
    const specialId = specialGraphNode.getAttribute('data-testid')!.replace('graph-node-', '');
    const targetSpecial = spById.get(specialId)!;
    const expectedEntryEp = getEntryEpisodeForSpecial(targetSpecial, dataset)!;

    fireEvent.click(specialGraphNode);
    const inspector = container.querySelector('[data-testid="graph-node-inspector"]') as HTMLElement;
    expect(inspector).not.toBeNull();
    expect(inspector.textContent).toContain(targetSpecial.title_ko);

    const detailBtn = within(inspector).getByTestId('graph-inspector-detail-btn');
    fireEvent.click(detailBtn);
    expect(onOpenEpisode).toHaveBeenCalledWith(expectedEntryEp);
  });
});
