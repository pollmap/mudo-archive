import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveDataset, Episode, Special } from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import { buildSeriesEntryUnits } from '../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import App from '../App';
import BrowseGridView, { DEFAULT_BROWSE_FILTERS } from '../components/BrowseGridView';
import DetailModal from '../components/DetailModal';
import HeroBillboard from '../components/HeroBillboard';
import InstantRandomView from '../components/InstantRandomView';
import NetflixHeader from '../components/NetflixHeader';
import YouTubeGuideModal from '../components/YouTubeGuideModal';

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
    vi.restoreAllMocks();
  });

  it('uses 1-based playlist position rather than raw part_index when segmented playlist has missing clips', () => {
    const dataset = loadRealDataset();
    const ep63 = dataset.episodes.find((e) => e.episode_id === 'ic-s03-e063') as Episode;
    expect(ep63).toBeDefined();

    const plan = buildEpisodeLinkPlan(ep63, { startPartIndex: 6 });
    expect(plan.level).toBe(1);
    expect(plan.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=qDdBoI9AK3g&list=PL72389288559F7206&index=4'
    );
  });

  it('HeroBillboard shuffle advances across diverse Part 1 entries without getting stuck on one episode', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);
    const units = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: true });

    let idx = 0;
    const onOpenDetail = vi.fn();
    const { rerender } = render(
      <HeroBillboard
        unit={units[0]}
        dataset={dataset}
        urlMode="https"
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={vi.fn()}
        onShuffleNext={() => {
          idx = (idx + 31) % units.length;
        }}
      />
    );

    const seenTitles = new Set<string>();
    for (let step = 0; step < 8; step += 1) {
      const currentUnit = units[idx];
      rerender(
        <HeroBillboard
          unit={currentUnit}
          dataset={dataset}
          urlMode="https"
          onOpenDetail={onOpenDetail}
          onOpenQueueSheet={vi.fn()}
          onShuffleNext={() => {
            idx = (idx + 31) % units.length;
          }}
        />
      );
      seenTitles.add(screen.getByTestId('hero-title').textContent ?? '');
      fireEvent.click(screen.getByTestId('hero-detail-btn'));
      const openedEp = onOpenDetail.mock.calls[step][0] as Episode;
      expect(['full_available', 'segmented_only']).toContain(openedEp.youtube.availability_status);
      if (currentUnit.kind === 'special' && currentUnit.special) {
        const expectedEntryId =
          currentUnit.special.entry_episode_id ?? currentUnit.orderedArc[0].episode_id;
        expect(openedEp.episode_id).toBe(expectedEntryId);
      }
      fireEvent.click(screen.getByTestId('hero-shuffle-btn'));
    }
    expect(seenTitles.size).toBeGreaterThanOrEqual(6);
  });

  it('InstantRandomView 1-click meal_companion chip & reshuffle produce non-overlapping picks and min-w-0 flex safety', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    render(
      <InstantRandomView
        dataset={dataset}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    const readTitles = () =>
      [1, 2, 3, 4, 5, 6].map((i) => {
        const card = screen.getByTestId(`random-rec-card-${i}`);
        return card.querySelector('h2')?.textContent?.trim() ?? '';
      });

    const batch1 = readTitles();
    expect(new Set(batch1).size).toBe(6);

    const launchBtn = screen.getByTestId('random-rec-launch-1');
    expect(launchBtn.className).toContain('min-w-0');

    // Reshuffle via ShuffleBag must yield 6 distinct titles with zero overlap against batch1
    fireEvent.click(screen.getByTestId('reshuffle-mood-btn'));
    const batch2 = readTitles();
    expect(new Set(batch2).size).toBe(6);
    for (const title of batch2) {
      expect(batch1).not.toContain(title);
    }

    // 1-click meal_companion chip filters only viewing_context.includes('meal_companion')
    fireEvent.click(screen.getByTestId('mood-preset-meal_companion'));
    const mealTitles = readTitles();
    expect(mealTitles.every((t) => t.length > 0)).toBe(true);
    for (const title of mealTitles) {
      const matchingSp = dataset.specials.find((s) => s.title_ko === title);
      const matchingEp = dataset.episodes.find((e) => e.title_ko === title);
      const hasMealContext = Boolean(
        matchingSp?.ontology.viewing_context.includes('meal_companion') ||
          matchingEp?.ontology.viewing_context.includes('meal_companion')
      );
      expect(hasMealContext, `Expected meal_companion viewing_context for "${title}"`).toBe(true);
    }
  });

  it('BrowseGridView episodes mode never leaks special_playlist_id and keeps min-w-0 on launch links', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    // Find an episode that belongs to a special with special_playlist_id but has no episode_playlist_id
    const targetEp = dataset.episodes.find(
      (ep) => Boolean(ep.youtube.special_playlist_id) && !ep.youtube.episode_playlist_id && ep.youtube.parts.length > 0
    )!;
    expect(targetEp).toBeDefined();

    render(
      <BrowseGridView
        dataset={dataset}
        mode="episodes"
        filters={{ ...DEFAULT_BROWSE_FILTERS, query: targetEp.title_ko }}
        urlMode="https"
        onFiltersChange={vi.fn()}
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    const launchAnchor = screen.getByTestId(`episode-play-${targetEp.episode_id}`) as HTMLAnchorElement;
    expect(launchAnchor.className).toContain('min-w-0');
    expect(launchAnchor.href).not.toContain(targetEp.youtube.special_playlist_id!);
    expect(launchAnchor.href).not.toContain('playlist?list=');
  });

  it('DetailModal renders single chronological CTA for reverse-order sp-s01-reckless-challenge without watch checkboxes', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const s01Special = dataset.specials.find((s) => s.special_id === 'sp-s01-reckless-challenge')!;
    const s01Eps = dataset.episodes.filter((e) => e.special_id === 'sp-s01-reckless-challenge');
    const s01Pl = dataset.playlists.find((p) => p.playlist_id === s01Special.playlist_id)!;

    const { container } = render(
      <DetailModal
        episode={s01Eps[0]}
        dataset={dataset}
        era={dataset.eras.find((e) => e.era_id === s01Special.era_id)}
        special={s01Special}
        specialEpisodes={s01Eps}
        specialPlaylist={s01Pl}
        relatedSpecials={[]}
        urlMode="https"
        onClose={vi.fn()}
        onSelectEpisode={vi.fn()}
        onSelectSpecial={vi.fn()}
        onSelectFilter={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    expect(screen.getByTestId('detail-reverse-order-warning')).toBeDefined();
    expect(container.querySelectorAll('[data-testid="detail-special-full-link"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid^="detail-special-chronological-queue-"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid^="part-checkbox-"]')).toHaveLength(0);
  });

  it('YouTubeGuideModal handles https <-> android_intent switching, >50 video batching, and keeps /watch_videos as HTTPS', () => {
    const dataset = loadRealDataset();
    const playableEps = dataset.episodes.filter((e) => e.youtube.parts.length > 0).slice(0, 60);
    const largePlan = buildEpisodeQueuePlan(playableEps, {
      labelPrefix: '대량 큐',
      urlMode: 'android_intent',
    });
    expect(largePlan.batches.length).toBeGreaterThanOrEqual(2);

    const onUrlModeChange = vi.fn();
    const { rerender } = render(
      <YouTubeGuideModal
        isOpen
        onClose={vi.fn()}
        urlMode="android_intent"
        onUrlModeChange={onUrlModeChange}
        activePlan={largePlan}
        activePlanTitle="대량 연속 큐"
        initialView="queue"
      />
    );

    const batch1Link = screen.getByTestId('batch-launch-link-1') as HTMLAnchorElement;
    expect(batch1Link.href).toMatch(/^https:\/\/www\.youtube\.com\/watch_videos\?video_ids=/);
    expect(screen.getByTestId('queue-batch-card-2')).toBeDefined();

    // Switch to OS Mode / Guide tab and toggle https <-> android_intent
    fireEvent.click(screen.getByTestId('modal-tab-guide'));
    expect(screen.getByTestId('url-mode-intent-btn').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('url-mode-https-btn'));
    expect(onUrlModeChange).toHaveBeenCalledWith('https');

    rerender(
      <YouTubeGuideModal
        isOpen
        onClose={vi.fn()}
        urlMode="https"
        onUrlModeChange={onUrlModeChange}
        activePlan={largePlan}
        activePlanTitle="대량 연속 큐"
        initialView="guide"
      />
    );
    expect(screen.getByTestId('url-mode-https-btn').getAttribute('aria-pressed')).toBe('true');
    const modalText = screen.getByTestId('youtube-guide-modal').textContent ?? '';
    expect(modalText).not.toContain('찜한 화');
    expect(modalText).not.toContain('안 본 화');
    expect(modalText).not.toContain('취향 추천');
    expect(modalText).not.toContain('시청 완료 체크');
  });

  it('SpecialsBrowseView treats multi as default (inactive reset), includes bridged sp-hanamana-3, resets back to multi, and offers single-special expansion banner', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const onFiltersChange = vi.fn();
    render(
      <BrowseGridView
        dataset={dataset}
        mode="specials"
        filters={DEFAULT_BROWSE_FILTERS}
        urlMode="https"
        onFiltersChange={onFiltersChange}
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    // Default multi scope is NOT considered an active filter -> reset button is disabled
    const resetBtn = screen.getByTestId('reset-filters-btn') as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(true);
    expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');

    // Switching to single enables reset button, and clicking reset restores specialScope: 'multi'
    cleanup();
    const onFiltersChange2 = vi.fn();
    render(
      <BrowseGridView
        dataset={dataset}
        mode="specials"
        filters={{ ...DEFAULT_BROWSE_FILTERS, specialScope: 'single' }}
        urlMode="https"
        onFiltersChange={onFiltersChange2}
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    const resetBtn2 = screen.getByTestId('reset-filters-btn') as HTMLButtonElement;
    expect(resetBtn2.disabled).toBe(false);
    fireEvent.click(resetBtn2);
    expect(onFiltersChange2).toHaveBeenCalledWith({
      ...DEFAULT_BROWSE_FILTERS,
      specialScope: 'multi',
    });

    // Query matching both multi and single specials shows 1-click expansion banner
    cleanup();
    const onFiltersChange3 = vi.fn();
    render(
      <BrowseGridView
        dataset={dataset}
        mode="specials"
        filters={{ ...DEFAULT_BROWSE_FILTERS, query: '무한도전' }}
        urlMode="https"
        onFiltersChange={onFiltersChange3}
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    const expandBtn = screen.getByTestId('expand-to-all-specials-btn');
    expect(expandBtn.textContent).toContain(`단편 특집 포함 전체(${dataset.specials.length}편)에서 보기`);
    fireEvent.click(expandBtn);
    expect(onFiltersChange3).toHaveBeenCalledWith({
      ...DEFAULT_BROWSE_FILTERS,
      query: '무한도전',
      specialScope: 'all',
    });
  });

  it('DetailModal uses w-10 whitespace-nowrap on special episode row numbers and routes >50-part special episode rows to onOpenQueueSheet', () => {
    const dataset = loadRealDataset();
    setDatasetForTest(dataset);

    const baseEp = dataset.episodes.find((e) => e.youtube.parts.length >= 2)!;
    const manyParts = Array.from({ length: 55 }, (_, i) => ({
      ...baseEp.youtube.parts[0],
      video_id: `synRowVid_${String(i + 1).padStart(2, '0')}`,
      part_index: i + 1,
      title: `파트 ${i + 1}`,
      tier: 'original_full_part' as const,
    }));
    const bigRowEp: Episode = {
      ...baseEp,
      episode_id: 'syn-row-big-ep',
      special_id: 'syn-row-big-sp',
      youtube: {
        ...baseEp.youtube,
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: manyParts,
      },
    };
    const bigSpecial: Special = {
      ...dataset.specials[0],
      special_id: 'syn-row-big-sp',
      title_ko: '행 큐 테스트 특집',
      episode_ids: [baseEp.episode_id, 'syn-row-big-ep'],
      episode_count: 2,
      playlist_id: null,
      availability_status: 'full_available',
      entry_episode_id: baseEp.episode_id,
    };
    const onOpenQueueSheet = vi.fn();

    render(
      <DetailModal
        episode={baseEp}
        dataset={{
          ...dataset,
          episodes: [...dataset.episodes, bigRowEp],
          specials: [...dataset.specials, bigSpecial],
        }}
        special={bigSpecial}
        specialEpisodes={[baseEp, bigRowEp]}
        relatedSpecials={[]}
        urlMode="https"
        onClose={vi.fn()}
        onSelectEpisode={vi.fn()}
        onSelectSpecial={vi.fn()}
        onSelectFilter={vi.fn()}
        onOpenQueueSheet={onOpenQueueSheet}
      />
    );

    const row = screen.getByTestId(`detail-special-ep-row-${bigRowEp.episode_id}`);
    const ordinalSpan = row.querySelector('span');
    expect(ordinalSpan?.className).toContain('w-10');
    expect(ordinalSpan?.className).toContain('whitespace-nowrap');

    const rowPlayBtn = screen.getByTestId(`detail-special-ep-play-${bigRowEp.episode_id}`);
    expect(rowPlayBtn.tagName).toBe('BUTTON');
    fireEvent.click(rowPlayBtn);
    expect(onOpenQueueSheet).toHaveBeenCalledTimes(1);
    expect(onOpenQueueSheet.mock.calls[0][0].batches.length).toBeGreaterThan(1);
  });

  it('NetflixHeader toggles dynamic aria-label from aria-expanded and closes search on Escape', () => {
    render(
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

    const toggleBtn = screen.getByTestId('header-search-toggle');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-label')).toBe('검색창 열기');

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.getAttribute('aria-label')).toBe('검색창 닫기');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-label')).toBe('검색창 열기');
  });

  it('resetting filters from seriesGroup=chase + specialScope=single unlocks auto-fallback so single-only search succeeds', async () => {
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
      const fileName = String(input).split('/').pop() ?? '';
      return new Response(JSON.stringify(fileMap[fileName]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('hero-billboard')).toBeDefined();
    });

    // Navigate to Specials tab and activate both seriesGroup='chase' and specialScope='single'
    fireEvent.click(screen.getByTestId('nav-tab-specials'));
    fireEvent.click(screen.getByTestId('special-lineage-chase'));
    fireEvent.click(screen.getByTestId('special-scope-single'));
    expect(screen.getByTestId('special-scope-single').getAttribute('aria-pressed')).toBe('true');

    // Click reset-filters-btn -> must reset seriesGroup='all', specialScope='multi', AND unlock auto-fallback
    fireEvent.click(screen.getByTestId('reset-filters-btn'));
    expect(screen.getByTestId('special-scope-multi').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('special-lineage-all').getAttribute('aria-pressed')).toBe('true');

    // Search a single-episode-only special ('빨간 하이힐') -> must auto-fallback to 'all'
    fireEvent.click(screen.getByTestId('header-search-toggle'));
    fireEvent.change(screen.getByTestId('header-search-input'), {
      target: { value: '빨간 하이힐' },
    });
    expect(screen.getByTestId('special-scope-all').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('browse-specials-list').textContent).toContain('빨간 하이힐');
  });
});
