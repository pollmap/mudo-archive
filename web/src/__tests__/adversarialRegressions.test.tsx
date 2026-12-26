import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode } from '../types/archive';
import { setDatasetForTest, clearDatasetCache } from '../lib/dataLoader';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { createEmptyWatchState, toggleEpisodeWatched } from '../lib/watchStore';
import { recommendByTaste } from '../lib/tasteEngine';
import ArchiveStructureViz from '../components/ArchiveStructureViz';
import DetailDrawer from '../components/DetailDrawer';
import OntologyGraphView from '../components/OntologyGraphView';
import QuickLaunchCard from '../components/QuickLaunchCard';
import TastePicker from '../components/TastePicker';
import EpisodeCard from '../components/EpisodeCard';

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

describe('adversarial regressions', () => {
  afterEach(() => {
    cleanup();
    clearDatasetCache();
  });

  it('uses 1-based playlist position rather than raw part_index when segmented playlist has missing clips', () => {
    const dataset = loadRealDataset();
    // ic-s03-e063 has part_index [2, 4, 5, 6, 7, 8] in a 6-item playlist PL72389288559F7206
    const ep63 = dataset.episodes.find((e) => e.episode_id === 'ic-s03-e063') as Episode;
    expect(ep63).toBeDefined();

    const plan = buildEpisodeLinkPlan(ep63, { startPartIndex: 6 });
    expect(plan.level).toBe(1);
    // qDdBoI9AK3g (#06) is the 4th item in PL72389288559F7206 (not 6th!)
    expect(plan.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=qDdBoI9AK3g&list=PL72389288559F7206&index=4'
    );
  });

  it('excludes watched episodes from TastePicker special launch URL when excludeWatched is active', () => {
    const dataset = loadRealDataset();
    const selection = {
      answers: {
        q1_mood: ['dopamine_chase'],
        q2_pace: ['weekend_binge'],
        q3_members: ['scammer_line'],
        q4_era: ['golden_peak'],
      },
      excludeWatched: true,
      onlyOriginalFull: false,
    };

    const baselineRecs = recommendByTaste(dataset, selection, createEmptyWatchState(), { limit: 5 });
    const targetRec = baselineRecs.find(
      (r) => r.kind === 'special' && r.special?.playlist_id && r.episodes.length >= 2
    );
    expect(targetRec).toBeDefined();

    // Mark the first episode of that recommended special as watched
    const firstEp = targetRec!.episodes[0];
    const watchState = toggleEpisodeWatched(createEmptyWatchState(), firstEp, true);

    render(
      <TastePicker
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('taste-option-dopamine_chase'));
    fireEvent.click(screen.getByTestId('taste-option-weekend_binge'));
    fireEvent.click(screen.getByTestId('taste-option-scammer_line'));
    fireEvent.click(screen.getByTestId('taste-option-golden_peak'));
    fireEvent.click(screen.getByTestId('taste-submit-btn'));

    const cards = screen.getAllByTestId(/^taste-rec-card-/);
    const matchingCard = cards.find((el) => el.textContent?.includes(targetRec!.title_ko));
    expect(matchingCard).toBeDefined();

    const launchAnchor = matchingCard!.querySelector(
      'a[data-testid^="taste-rec-launch-"]'
    ) as HTMLAnchorElement | null;
    expect(launchAnchor).not.toBeNull();
    // Because 1 episode is watched and excludeWatched=true, it must NOT link to the unfiltered full playlist
    expect(launchAnchor!.href).not.toBe(
      `https://www.youtube.com/playlist?list=${targetRec!.special!.playlist_id}`
    );
  });

  it('prevents flex-1 YouTube launch links from pushing sibling action buttons off-screen', () => {
    const dataset = loadRealDataset();
    const ep1 = dataset.episodes[0];
    const watchState = createEmptyWatchState();

    render(
      <TastePicker
        dataset={dataset}
        watchState={watchState}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('taste-option-dopamine_chase'));
    fireEvent.click(screen.getByTestId('taste-option-weekend_binge'));
    fireEvent.click(screen.getByTestId('taste-option-scammer_line'));
    fireEvent.click(screen.getByTestId('taste-option-golden_peak'));
    fireEvent.click(screen.getByTestId('taste-submit-btn'));

    const tasteQueueLaunch = screen.getByTestId('taste-queue-launch-link');
    expect(tasteQueueLaunch.className).toContain('min-w-0');

    render(
      <EpisodeCard
        episode={ep1}
        watchStatus="unwatched"
        isBookmarked={false}
        urlMode="https"
        tagLabelMap={new Map()}
        onOpenDetail={vi.fn()}
        onToggleWatched={vi.fn()}
        onToggleBookmark={vi.fn()}
      />
    );
    const epLaunch = screen.getByTestId(`yt-launch-${ep1.episode_id}`);
    expect(epLaunch.className).toContain('min-w-0');
  });

  it('caps OntologyGraphView visible SVG nodes at <= 22 on large clusters and renders 2005-2018 ArchiveStructureViz on real data', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const { container } = render(
      <OntologyGraphView
        dataset={dataset}
        urlMode="https"
        onOpenEpisode={vi.fn()}
      />
    );
    // Switch to 'talk' cluster (49 nodes in data/ontology.json) -> MUST cap SVG nodes <= 22
    fireEvent.click(screen.getByTestId('graph-cluster-btn-talk'));
    const svgNodes = container.querySelectorAll('[data-graph-node="true"]');
    expect(svgNodes.length).toBeGreaterThan(0);
    expect(svgNodes.length).toBeLessThanOrEqual(22);

    // ArchiveStructureViz renders all 14 years (2005..2018)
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
    for (let yr = 2005; yr <= 2018; yr += 1) {
      expect(screen.getByTestId(`year-matrix-row-${yr}`)).toBeDefined();
    }
  });

  it('renders single chronological CTA for reverse-order sp-s01-reckless-challenge and QuickLaunchCard never cold-starts on Part 2+', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const s01Special = dataset.specials.find((s) => s.special_id === 'sp-s01-reckless-challenge')!;
    const s01Eps = dataset.episodes.filter((e) => e.special_id === 'sp-s01-reckless-challenge');
    const s01Pl = dataset.playlists.find((p) => p.playlist_id === s01Special.playlist_id)!;

    const { container } = render(
      <DetailDrawer
        episode={s01Eps[0]}
        dataset={dataset}
        era={dataset.eras.find((e) => e.era_id === s01Special.era_id)}
        special={s01Special}
        specialEpisodes={s01Eps}
        specialPlaylist={s01Pl}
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
    expect(screen.getByTestId('detail-reverse-order-warning')).toBeDefined();
    expect(screen.getByTestId('special-sub-chapters-sp-s01-reckless-challenge')).toBeDefined();
    expect(container.querySelectorAll('[data-testid="detail-special-full-link"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid^="detail-special-chronological-queue-"]')).toHaveLength(1);

    // QuickLaunchCard cold-start checks across multiple "다른 화" picks
    cleanup();
    render(
      <QuickLaunchCard
        dataset={dataset}
        watchState={createEmptyWatchState()}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
        onOpenYouTubeGuide={vi.fn()}
        onGoExploreSpecials={vi.fn()}
        onGoExploreBeginner={vi.fn()}
        onGoTaste={vi.fn()}
      />
    );
    for (let step = 0; step < 5; step += 1) {
      const cardText = screen.getByTestId('today-mudo-card').textContent ?? '';
      const m = cardText.match(/통산\s*(\d+)화/);
      expect(m).not.toBeNull();
      const pickedEp = dataset.episodes.find((e) => e.global_number === Number(m![1]))!;
      expect(['full_available', 'segmented_only']).toContain(pickedEp.youtube.availability_status);
      if (pickedEp.special_id) {
        const sp = dataset.specials.find((s) => s.special_id === pickedEp.special_id)!;
        if (sp.episode_count >= 2) {
          const expectedEntryId = sp.entry_episode_id ?? sp.episode_ids[0];
          expect(pickedEp.episode_id).toBe(expectedEntryId);
        }
      }
      fireEvent.click(screen.getByTestId('refresh-today-pick-btn'));
    }
  });
});
