import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode } from '../types/archive';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { createEmptyWatchState, toggleEpisodeWatched } from '../lib/watchStore';
import { recommendByTaste } from '../lib/tasteEngine';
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
});
