import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { clearDatasetCache } from '../lib/dataLoader';
import { buildSignatureLineages } from '../lib/atlasData';
import { createShuffleBag } from '../lib/randomPicker';
import { getCandidatesForMood } from '../lib/tasteEngine';
import App from '../App';
import DetailModal from '../components/DetailModal';
import { ThumbnailImage } from '../components/ThumbnailImage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DATA_DIR = path.resolve(__dirname, '../../../web/public/data');

function readPublicJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename), 'utf8')) as T;
}

describe('Gate 2 Challenger Visual & Layout Regressions', () => {
  afterEach(() => {
    cleanup();
    clearDatasetCache();
    vi.restoreAllMocks();
  });

  it('compact ThumbnailImage with explicit width class (w-24/w-20) must not also include w-full that overrides it in Tailwind v4', () => {
    const { getByTestId } = render(
      <ThumbnailImage
        thumbnailUrl="https://i.ytimg.com/vi/1Bz9wuwhoQY/maxresdefault.jpg"
        alt="compact thumb"
        compact
        className="w-24 shrink-0 rounded-md"
        testId="compact-thumb"
      />
    );

    const el = getByTestId('compact-thumb');
    const classes = el.className.split(/\s+/);
    expect(classes).toContain('w-24');
    expect(classes).not.toContain('w-full');
  });

  it('DetailModal part thumbnail row preserves w-24 without w-full override and contains zero watch checkboxes', () => {
    const dataset: ArchiveDataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    const multiPartEp = dataset.episodes.find((e) => e.youtube.parts.length >= 2)!;

    const { container, getByTestId } = render(
      <DetailModal
        episode={multiPartEp}
        dataset={dataset}
        specialEpisodes={[multiPartEp]}
        relatedSpecials={[]}
        urlMode="https"
        onClose={() => {}}
        onSelectEpisode={() => {}}
        onSelectSpecial={() => {}}
        onSelectFilter={() => {}}
        onOpenQueueSheet={() => {}}
      />
    );

    const firstPartVideoId = multiPartEp.youtube.parts[0].video_id;
    const thumbEl = getByTestId(`detail-part-thumb-${firstPartVideoId}`);
    const classes = thumbEl.className.split(/\s+/);
    expect(classes).toContain('w-24');
    expect(classes).not.toContain('w-full');

    // No watch-history checkboxes in DetailModal
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid^="part-checkbox-"]')).toHaveLength(0);
  });

  it('pressing Escape when YouTubeGuideModal is stacked over DetailModal closes only YouTubeGuideModal and keeps DetailModal open', async () => {
    clearDatasetCache();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const fileMap: Record<string, unknown> = {
      'eras.json': readPublicJson<Era[]>('eras.json'),
      'ontology.json': readPublicJson<OntologyConfig>('ontology.json'),
      'specials.json': readPublicJson<Special[]>('specials.json'),
      'episodes.json': readPublicJson<Episode[]>('episodes.json'),
      'youtube_catalog.json': readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      'playlists.json': readPublicJson<PlaylistEntry[]>('playlists.json'),
      'coverage_report.json': readPublicJson<CoverageReport>('coverage_report.json'),
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const fileName = url.split('/').pop() ?? '';
      return new Response(JSON.stringify(fileMap[fileName]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);
    await waitFor(
      () => {
        expect(screen.getByTestId('hero-detail-btn')).toBeDefined();
      },
      { timeout: 5000 }
    );

    // 1. Open DetailModal
    fireEvent.click(screen.getByTestId('hero-detail-btn'));
    expect(screen.getByTestId('detail-modal')).toBeDefined();

    // 2. Open YouTubeGuideModal on top of DetailModal via 큐·ID 복사
    fireEvent.click(screen.getByTestId('detail-open-export-btn'));
    expect(screen.getByTestId('youtube-guide-modal')).toBeDefined();

    // 3. First Escape must close ONLY the topmost YouTubeGuideModal, leaving DetailModal open
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('youtube-guide-modal')).toBeNull();
    expect(screen.getByTestId('detail-modal')).toBeDefined();

    // 4. Second Escape closes DetailModal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('detail-modal')).toBeNull();
  });

  it('DetailModal routes >50-video multi-batch special primary & special CTAs through onOpenQueueSheet', () => {
    const dataset: ArchiveDataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    const baseEp = dataset.episodes.find((e) => e.youtube.parts.length >= 2)!;
    const manyParts = Array.from({ length: 55 }, (_, i) => ({
      ...baseEp.youtube.parts[0],
      video_id: `synVid_${String(i + 1).padStart(2, '0')}`,
      part_index: i + 1,
      title: `파트 ${i + 1}`,
      tier: 'original_full_part' as const,
    }));
    const bigEp: Episode = {
      ...baseEp,
      episode_id: 'syn-big-ep',
      special_id: 'syn-big-sp',
      youtube: {
        ...baseEp.youtube,
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: manyParts,
      },
    };
    const bigSpecial: Special = {
      ...dataset.specials[0],
      special_id: 'syn-big-sp',
      title_ko: '대용량 테스트 특집',
      episode_ids: ['syn-big-ep'],
      episode_count: 2,
      playlist_id: null,
      availability_status: 'full_available',
      entry_episode_id: 'syn-big-ep',
    };
    const onOpenQueueSheet = vi.fn();

    render(
      <DetailModal
        episode={bigEp}
        dataset={{
          ...dataset,
          episodes: [...dataset.episodes, bigEp],
          specials: [...dataset.specials, bigSpecial],
        }}
        special={bigSpecial}
        specialEpisodes={[bigEp]}
        relatedSpecials={[]}
        urlMode="https"
        onClose={() => {}}
        onSelectEpisode={() => {}}
        onSelectSpecial={() => {}}
        onSelectFilter={() => {}}
        onOpenQueueSheet={onOpenQueueSheet}
      />
    );

    const primaryPlayBtn = screen.getByTestId('detail-youtube-launch-link');
    expect(primaryPlayBtn.tagName).toBe('BUTTON');
    expect(primaryPlayBtn.textContent).toContain('2묶음');
    fireEvent.click(primaryPlayBtn);
    expect(onOpenQueueSheet).toHaveBeenCalledTimes(1);
    expect(onOpenQueueSheet.mock.calls[0][0].batches).toHaveLength(2);
  });

  it('createShuffleBag prevents tail-of-cycle sitcom_skit 6/6 clustering across a full 235-item cycle in "all"', () => {
    const dataset: ArchiveDataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    const candidates = getCandidatesForMood(dataset, 'all', { onlyOriginalFull: true });
    let s = 2027 >>> 0;
    const rng = () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const bag = createShuffleBag(candidates, rng);
    const maxSitcomAllowed = 4; // pool is 101/235 (~2.59 per 6-card draw); 5-6/6 means tail collapse
    for (let drawIdx = 0; drawIdx < 39; drawIdx += 1) {
      const batch = bag.drawMany(6);
      const sitcomCount = batch.filter((u) => u.primaryFormat === 'sitcom_skit').length;
      expect(
        sitcomCount,
        `draw ${drawIdx} had ${sitcomCount}/6 sitcom_skit items`
      ).toBeLessThanOrEqual(maxSitcomAllowed);
    }
  });

  it('buildSignatureLineages maintains >= 5% separation between same-lane milestones so pills do not overlap on desktop', () => {
    const dataset: ArchiveDataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    const tracks = buildSignatureLineages(dataset);
    for (const track of tracks) {
      for (const lane of [0, 1] as const) {
        const laneNodes = track.milestones.filter((m) => m.lane === lane);
        for (let i = 1; i < laneNodes.length; i += 1) {
          const prev = laneNodes[i - 1];
          const curr = laneNodes[i];
          expect(
            curr.positionPct - prev.positionPct,
            `[${track.id}] same-lane (${lane}) collision between ${prev.special.special_id} (${prev.positionPct}%) and ${curr.special.special_id} (${curr.positionPct}%)`
          ).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });
});
