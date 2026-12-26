import { useEffect, useMemo, useState } from 'react';
import type {
  ArchiveDataset,
  Episode,
  OntologyAxisKey,
  Special,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from './types/archive';
import {
  getEntryEpisodeForSpecial,
  getEpisodeById,
  getEpisodesForSpecial,
  getEraById,
  getPlaylistById,
  getSpecialById,
  loadArchiveDataset,
} from './lib/dataLoader';
import {
  getOverallCompletionStats,
  loadWatchState,
  resetWatchState,
  saveWatchState,
  toggleBookmark,
  toggleEpisodeWatched,
  togglePartWatched,
} from './lib/watchStore';
import LayoutShell, { type NavTab } from './components/LayoutShell';
import QuickLaunchCard from './components/QuickLaunchCard';
import OntologyExplorer, {
  DEFAULT_EXPLORE_FILTERS,
  type ExploreFilterState,
} from './components/OntologyExplorer';
import TastePicker from './components/TastePicker';
import WatchProgressView from './components/WatchProgressView';
import DetailDrawer from './components/DetailDrawer';
import YouTubeGuideModal from './components/YouTubeGuideModal';

const URL_MODE_STORAGE_KEY = 'mudo_archive_yt_mode_v1';

function loadSavedUrlMode(): YouTubeUrlMode {
  try {
    const saved = window.localStorage.getItem(URL_MODE_STORAGE_KEY);
    if (saved === 'android_intent' || saved === 'https') {
      return saved;
    }
  } catch {
    // Ignore storage access failures
  }
  return 'https';
}

export default function App() {
  const [dataset, setDataset] = useState<ArchiveDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [watchState, setWatchState] = useState<WatchState>(() => loadWatchState());
  const [urlMode, setUrlMode] = useState<YouTubeUrlMode>(() => loadSavedUrlMode());
  const [exploreFilters, setExploreFilters] = useState<ExploreFilterState>(
    DEFAULT_EXPLORE_FILTERS
  );
  const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(null);

  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [modalPlan, setModalPlan] = useState<YouTubeLinkPlan | null>(null);
  const [modalPlanTitle, setModalPlanTitle] = useState('');
  const [modalInitialView, setModalInitialView] = useState<'queue' | 'guide'>('guide');

  const fetchDataset = async (force = false) => {
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadArchiveDataset(force);
      setDataset(loaded);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '아카이브 데이터를 불러오지 못했습니다.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDataset(false);
  }, []);

  const updateWatchState = (updater: (prev: WatchState) => WatchState) => {
    setWatchState((prev) => {
      const next = updater(prev);
      saveWatchState(next);
      return next;
    });
  };

  const handleUrlModeChange = (nextMode: YouTubeUrlMode) => {
    setUrlMode(nextMode);
    try {
      window.localStorage.setItem(URL_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage access failures
    }
  };

  const handleToggleWatched = (episode: Episode) => {
    updateWatchState((prev) => toggleEpisodeWatched(prev, episode));
  };

  const handleTogglePartWatched = (episode: Episode, partIndex: number) => {
    updateWatchState((prev) => togglePartWatched(prev, episode, partIndex));
  };

  const handleToggleBookmark = (episodeId: string) => {
    updateWatchState((prev) => toggleBookmark(prev, episodeId));
  };

  const handleImportWatchState = (next: WatchState) => {
    saveWatchState(next);
    setWatchState(next);
  };

  const handleResetWatchState = () => {
    const empty = resetWatchState();
    setWatchState(empty);
  };

  const handleOpenQueueSheet = (plan: YouTubeLinkPlan, title: string) => {
    setModalPlan(plan);
    setModalPlanTitle(title);
    setModalInitialView('queue');
    setGuideModalOpen(true);
  };

  const handleOpenYouTubeGuide = () => {
    setModalPlan(null);
    setModalPlanTitle('');
    setModalInitialView('guide');
    setGuideModalOpen(true);
  };

  const handleSelectOntologyTag = (axis: OntologyAxisKey, tagId: string) => {
    setSelectedEpisode(null);
    setExploreFilters({
      ...DEFAULT_EXPLORE_FILTERS,
      viewMode: 'episodes',
      [axis]: tagId,
    });
    setActiveTab('explore');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectSpecialFromDrawer = (special: Special) => {
    if (!dataset) return;
    const entryEp = getEntryEpisodeForSpecial(special, dataset);
    if (entryEp) {
      setSelectedEpisode(entryEp);
    } else {
      setSelectedEpisode(null);
      setExploreFilters({
        ...DEFAULT_EXPLORE_FILTERS,
        viewMode: 'specials',
        query: special.title_ko,
      });
      setActiveTab('explore');
    }
  };

  const overallStats = useMemo(() => {
    if (!dataset) {
      return {
        watchedCount: 0,
        totalCount: 616,
        bookmarkedCount: watchState.bookmarked.length,
      };
    }
    return getOverallCompletionStats(watchState, dataset.episodes);
  }, [dataset, watchState]);

  const selectedContext = useMemo(() => {
    if (!dataset || !selectedEpisode) return null;
    const era = getEraById(selectedEpisode.era_id, dataset);
    const special = selectedEpisode.special_id
      ? getSpecialById(selectedEpisode.special_id, dataset)
      : undefined;
    const specialEpisodes = special
      ? getEpisodesForSpecial(special.special_id, dataset)
      : [];
    const specialPlaylist = special?.playlist_id
      ? getPlaylistById(special.playlist_id, dataset)
      : undefined;
    const prevEpisode = selectedEpisode.relations.prev_episode_id
      ? getEpisodeById(selectedEpisode.relations.prev_episode_id, dataset)
      : undefined;
    const nextEpisode = selectedEpisode.relations.next_episode_id
      ? getEpisodeById(selectedEpisode.relations.next_episode_id, dataset)
      : undefined;
    const relatedSpecials = selectedEpisode.relations.related_special_ids
      .map((id) => getSpecialById(id, dataset))
      .filter((s): s is Special => Boolean(s));

    return {
      era,
      special,
      specialEpisodes,
      specialPlaylist,
      prevEpisode,
      nextEpisode,
      relatedSpecials,
    };
  }, [dataset, selectedEpisode]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] text-center space-y-4">
          <img
            src="./brand/mudo-logo.png"
            alt="무한도전 공식 로고"
            className="h-20 w-auto mx-auto object-contain mudo-logo-sticker"
          />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black tracking-widest">
            MUDOFLIX
          </div>
          <p className="text-[15px] font-extrabold text-white">
            무한도전 616화 아카이브를 불러오는 중입니다
          </p>
          <p className="text-[12px] text-[#B3B3B3]">
            2005–2018 시간축 온톨로지와 공식 YouTube 원본 인덱스를 준비하고 있습니다.
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !dataset) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] rounded-2xl bg-[#181818] border border-white/10 p-6 text-center space-y-3">
          <h1 className="text-[16px] font-extrabold text-white">
            데이터를 불러오지 못했습니다
          </h1>
          <p className="text-[12px] text-[#B3B3B3] leading-relaxed">
            {loadError ?? 'data/*.json 파일을 확인해 주세요.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchDataset(true)}
            className="w-full min-h-[44px] rounded-xl bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-extrabold transition-colors"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  const isOntologyActive = activeTab === 'explore' && exploreFilters.viewMode === 'ontology';

  return (
    <>
      <LayoutShell
        activeTab={activeTab}
        onTabChange={(tab) => {
          if (tab === 'explore' && exploreFilters.viewMode === 'ontology') {
            setExploreFilters((prev) => ({ ...prev, viewMode: 'specials' }));
          }
          setActiveTab(tab);
          window.scrollTo({ top: 0 });
        }}
        urlMode={urlMode}
        onOpenYouTubeGuide={handleOpenYouTubeGuide}
        watchedCount={overallStats.watchedCount}
        totalCount={overallStats.totalCount}
        bookmarkedCount={overallStats.bookmarkedCount}
        isOntologyActive={isOntologyActive}
        onOpenOntology={() => {
          setExploreFilters({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'ontology' });
          setActiveTab('explore');
          window.scrollTo({ top: 0 });
        }}
        quickSearchQuery={exploreFilters.query}
        onQuickSearchSubmit={(query) => {
          setExploreFilters({
            ...DEFAULT_EXPLORE_FILTERS,
            viewMode: 'specials',
            query,
          });
          setActiveTab('explore');
          window.scrollTo({ top: 0 });
        }}
      >
        {activeTab === 'home' && (
          <QuickLaunchCard
            dataset={dataset}
            watchState={watchState}
            urlMode={urlMode}
            onOpenDetail={setSelectedEpisode}
            onOpenQueueSheet={handleOpenQueueSheet}
            onOpenYouTubeGuide={handleOpenYouTubeGuide}
            onGoExploreSpecials={() => {
              setExploreFilters({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials' });
              setActiveTab('explore');
            }}
            onGoExploreOntology={() => {
              setExploreFilters({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'ontology' });
              setActiveTab('explore');
            }}
            onGoExploreBeginner={() => {
              setExploreFilters({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'episodes',
                viewing_context: 'first_timer_pick',
              });
              setActiveTab('explore');
            }}
            onGoTaste={() => setActiveTab('taste')}
          />
        )}

        {activeTab === 'explore' && (
          <OntologyExplorer
            dataset={dataset}
            watchState={watchState}
            urlMode={urlMode}
            filters={exploreFilters}
            onFiltersChange={setExploreFilters}
            onOpenDetail={setSelectedEpisode}
            onToggleWatched={handleToggleWatched}
            onToggleBookmark={handleToggleBookmark}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}

        {activeTab === 'taste' && (
          <TastePicker
            dataset={dataset}
            watchState={watchState}
            urlMode={urlMode}
            onOpenDetail={setSelectedEpisode}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}

        {activeTab === 'progress' && (
          <WatchProgressView
            dataset={dataset}
            watchState={watchState}
            urlMode={urlMode}
            onOpenDetail={setSelectedEpisode}
            onToggleBookmark={handleToggleBookmark}
            onImportWatchState={handleImportWatchState}
            onResetWatchState={handleResetWatchState}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}
      </LayoutShell>

      {/* Episode Detail Bottom Sheet */}
      {selectedEpisode && selectedContext && (
        <DetailDrawer
          episode={selectedEpisode}
          dataset={dataset}
          era={selectedContext.era}
          special={selectedContext.special}
          specialEpisodes={selectedContext.specialEpisodes}
          specialPlaylist={selectedContext.specialPlaylist}
          prevEpisode={selectedContext.prevEpisode}
          nextEpisode={selectedContext.nextEpisode}
          relatedSpecials={selectedContext.relatedSpecials}
          ontology={dataset.ontology}
          watchState={watchState}
          urlMode={urlMode}
          onClose={() => setSelectedEpisode(null)}
          onSelectEpisode={setSelectedEpisode}
          onSelectSpecial={handleSelectSpecialFromDrawer}
          onToggleWatched={handleToggleWatched}
          onTogglePartWatched={handleTogglePartWatched}
          onToggleBookmark={handleToggleBookmark}
          onSelectOntologyTag={handleSelectOntologyTag}
          onOpenQueueSheet={handleOpenQueueSheet}
        />
      )}

      {/* Mobile YouTube Guide + >50-Video Batch Queue Sheet */}
      <YouTubeGuideModal
        isOpen={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        urlMode={urlMode}
        onUrlModeChange={handleUrlModeChange}
        activePlan={modalPlan}
        activePlanTitle={modalPlanTitle}
        initialView={modalInitialView}
      />
    </>
  );
}
