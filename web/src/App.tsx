import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ArchiveDataset,
  BrowseFilterState,
  BrowseSortMode,
  Episode,
  NavTab,
  SeriesEntryUnit,
  Special,
  SpecialScopeFilter,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from './types/archive';
import { scoreSearchMatch } from './lib/atlasData';
import {
  getEntryEpisodeForSpecial,
  getEpisodeById,
  getEpisodesForSpecial,
  getEraById,
  getPlaylistById,
  getSpecialById,
  loadArchiveDataset,
} from './lib/dataLoader';
import { createShuffleBag, type ShuffleBag } from './lib/randomPicker';
import {
  buildSeriesEntryUnits,
  isAnyPlayableStatus,
  isOriginalFullPlayable,
} from './lib/seriesEntry';
import { NetflixHeader } from './components/NetflixHeader';
import { HeroBillboard } from './components/HeroBillboard';
import { Top10Rail } from './components/Top10Rail';
import { ContentRail } from './components/ContentRail';
import { ArchiveAtlasSection } from './components/ArchiveAtlasSection';
import { BrowseGridView } from './components/BrowseGridView';
import { countMatchingSpecialsForScope } from './components/SpecialsBrowseView';
import { InstantRandomView } from './components/InstantRandomView';
import { DetailModal } from './components/DetailModal';
import YouTubeGuideModal from './components/YouTubeGuideModal';

const URL_MODE_STORAGE_KEY = 'mudo_youtube_url_mode';

const TOP_10_CANONICAL_IDS = [
  'sp-money-bag',
  'sp-pimple-break',
  'sp-freeway-festival-2013',
  'sp-wrestling-wm7',
  'sp-bobsleigh-2009',
  'sp-infinite-company-gd-2012',
  'sp-wanted-2015',
  'sp-motchinso-1',
  'sp-catch-tail-2009',
  'sp-totoga-3-hot',
] as const;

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

function getUnitFormats(unit: SeriesEntryUnit): string[] {
  const set = new Set<string>();
  for (const f of unit.special?.ontology.format ?? []) set.add(f);
  for (const f of unit.entryEpisode.ontology.format ?? []) set.add(f);
  if (unit.primaryFormat) set.add(unit.primaryFormat);
  return [...set];
}

function getUnitViewingContexts(unit: SeriesEntryUnit): string[] {
  const set = new Set<string>(unit.viewingContexts);
  for (const vc of unit.special?.ontology.viewing_context ?? []) set.add(vc);
  for (const vc of unit.entryEpisode.ontology.viewing_context ?? []) set.add(vc);
  return [...set];
}

function isDefaultSpecialReset(next: BrowseFilterState): boolean {
  return (
    next.query === '' &&
    next.eraId === '' &&
    next.year === null &&
    next.format === '' &&
    next.mood === '' &&
    !next.onlyFullAvailable &&
    next.specialScope === 'multi' &&
    next.sort === 'chronological'
  );
}

export default function App() {
  const [dataset, setDataset] = useState<ArchiveDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [urlMode, setUrlMode] = useState<YouTubeUrlMode>(() => loadSavedUrlMode());

  // Shared cross-tab search & genre/mood/availability filters
  const [sharedQuery, setSharedQuery] = useState('');
  const [sharedFormat, setSharedFormat] = useState('');
  const [sharedMood, setSharedMood] = useState('');
  const [sharedOnlyFullAvailable, setSharedOnlyFullAvailable] = useState(false);

  // Isolated Specials tab filters
  const [specialScope, setSpecialScope] = useState<SpecialScopeFilter>('multi');
  const [specialScopeLocked, setSpecialScopeLocked] = useState(false);
  const [specialEraId, setSpecialEraId] = useState('');
  const [specialSeriesGroup, setSpecialSeriesGroup] = useState('all');
  const specialSeriesGroupRef = useRef('all');
  const [specialSort, setSpecialSort] = useState<BrowseSortMode>('chronological');

  // Isolated Episodes tab filters
  const [episodeYear, setEpisodeYear] = useState<number | null>(null);
  const [episodeEraId, setEpisodeEraId] = useState('');
  const [episodeSort, setEpisodeSort] = useState<BrowseSortMode>('chronological');

  const [detailEpisode, setDetailEpisode] = useState<Episode | null>(null);
  const [heroUnit, setHeroUnit] = useState<SeriesEntryUnit | null>(null);

  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [modalPlan, setModalPlan] = useState<YouTubeLinkPlan | null>(null);
  const [modalPlanTitle, setModalPlanTitle] = useState('');
  const [modalInitialView, setModalInitialView] = useState<'queue' | 'guide'>('guide');

  const heroBagRef = useRef<ShuffleBag | null>(null);

  const fetchDataset = async (force = false) => {
    setLoading(true);
    setLoadError(null);
    heroBagRef.current = null;
    setHeroUnit(null);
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

  const specialsFilters: BrowseFilterState = useMemo(
    () => ({
      query: sharedQuery,
      eraId: specialEraId,
      year: null,
      format: sharedFormat,
      mood: sharedMood,
      onlyFullAvailable: sharedOnlyFullAvailable,
      specialScope,
      sort: specialSort,
    }),
    [
      sharedFormat,
      sharedMood,
      sharedOnlyFullAvailable,
      sharedQuery,
      specialEraId,
      specialScope,
      specialSort,
    ]
  );

  const episodesFilters: BrowseFilterState = useMemo(
    () => ({
      query: sharedQuery,
      eraId: episodeEraId,
      year: episodeYear,
      format: sharedFormat,
      mood: sharedMood,
      onlyFullAvailable: sharedOnlyFullAvailable,
      specialScope: 'multi',
      sort: episodeSort,
    }),
    [
      episodeEraId,
      episodeSort,
      episodeYear,
      sharedFormat,
      sharedMood,
      sharedOnlyFullAvailable,
      sharedQuery,
    ]
  );

  const resolveScopeWithFallback = useCallback(
    (
      criteria: {
        query: string;
        eraId: string;
        format: string;
        mood: string;
        onlyFullAvailable: boolean;
        seriesGroup: string;
      },
      unlockScope: boolean
    ): SpecialScopeFilter => {
      if (!dataset) return 'multi';
      if (!unlockScope && specialScopeLocked) {
        return specialScope;
      }
      const multiCount = countMatchingSpecialsForScope(
        dataset,
        'multi',
        {
          query: criteria.query,
          eraId: criteria.eraId,
          year: null,
          format: criteria.format,
          mood: criteria.mood,
          onlyFullAvailable: criteria.onlyFullAvailable,
        },
        criteria.seriesGroup
      );
      if (multiCount > 0) {
        return 'multi';
      }
      const allCount = countMatchingSpecialsForScope(
        dataset,
        'all',
        {
          query: criteria.query,
          eraId: criteria.eraId,
          year: null,
          format: criteria.format,
          mood: criteria.mood,
          onlyFullAvailable: criteria.onlyFullAvailable,
        },
        criteria.seriesGroup
      );
      return allCount > 0 ? 'all' : 'multi';
    },
    [dataset, specialScope, specialScopeLocked]
  );

  const navigateToSpecialsWithFilter = useCallback(
    (opts: { format?: string; mood?: string; query?: string; seriesGroup?: string }) => {
      const nextQuery = opts.query ?? '';
      const nextFormat = opts.format ?? '';
      const nextMood = opts.mood ?? '';
      const nextSeriesGroup = opts.seriesGroup ?? 'all';

      setSharedQuery(nextQuery);
      setSharedFormat(nextFormat);
      setSharedMood(nextMood);
      setSharedOnlyFullAvailable(false);
      setSpecialEraId('');
      specialSeriesGroupRef.current = nextSeriesGroup;
      setSpecialSeriesGroup(nextSeriesGroup);
      setSpecialSort('chronological');
      setSpecialScopeLocked(false);
      setSpecialScope(
        resolveScopeWithFallback(
          {
            query: nextQuery,
            eraId: '',
            format: nextFormat,
            mood: nextMood,
            onlyFullAvailable: false,
            seriesGroup: nextSeriesGroup,
          },
          true
        )
      );
      setActiveTab('specials');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [resolveScopeWithFallback]
  );

  const playableUnits = useMemo(() => {
    if (!dataset) return [];
    const fullUnits = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: true });
    if (fullUnits.length > 0) return fullUnits;
    return buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: false }).filter((u) =>
      isAnyPlayableStatus(u.entryEpisode.youtube.availability_status)
    );
  }, [dataset]);

  const allPlayableUnits = useMemo(() => {
    if (!dataset) return [];
    return buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: false }).filter((u) =>
      isAnyPlayableStatus(u.entryEpisode.youtube.availability_status)
    );
  }, [dataset]);

  const { initialHeroUnit, initialHeroBag } = useMemo(() => {
    if (playableUnits.length === 0) {
      return { initialHeroUnit: null, initialHeroBag: null };
    }
    const bag = createShuffleBag(playableUnits);
    return { initialHeroUnit: bag.next(), initialHeroBag: bag };
  }, [playableUnits]);

  const activeHeroUnit = heroUnit ?? initialHeroUnit;

  const top10Units = useMemo(() => {
    if (!dataset) return [];
    const byId = new Map<string, SeriesEntryUnit>();
    for (const unit of allPlayableUnits) {
      byId.set(unit.id, unit);
      if (unit.special?.special_id) {
        byId.set(unit.special.special_id, unit);
      }
    }

    const picked: SeriesEntryUnit[] = [];
    const seenIds = new Set<string>();

    for (const canonicalId of TOP_10_CANONICAL_IDS) {
      const match = byId.get(canonicalId);
      if (match && !seenIds.has(match.id)) {
        seenIds.add(match.id);
        picked.push(match);
      }
    }

    if (picked.length < 10) {
      const multiPool = playableUnits.filter(
        (u) => u.kind === 'special' && u.orderedArc.length >= 2
      );
      for (const unit of multiPool) {
        if (picked.length >= 10) break;
        if (!seenIds.has(unit.id)) {
          seenIds.add(unit.id);
          picked.push(unit);
        }
      }
    }

    if (picked.length < 10) {
      for (const unit of allPlayableUnits) {
        if (picked.length >= 10) break;
        if (!seenIds.has(unit.id)) {
          seenIds.add(unit.id);
          picked.push(unit);
        }
      }
    }

    return picked.slice(0, 10);
  }, [allPlayableUnits, dataset, playableUnits]);

  const themedRails = useMemo(() => {
    if (playableUnits.length === 0) {
      return [];
    }

    const chaseItems = playableUnits
      .filter((u) => getUnitFormats(u).includes('chase'))
      .slice(0, 20);
    const musicItems = playableUnits
      .filter((u) => getUnitFormats(u).includes('music_festival'))
      .slice(0, 20);
    const sitcomItems = playableUnits
      .filter((u) => getUnitFormats(u).includes('sitcom_skit'))
      .slice(0, 20);
    const longTravelItems = playableUnits
      .filter((u) => {
        const fmts = getUnitFormats(u);
        return fmts.includes('long_project') || fmts.includes('travel_variety');
      })
      .slice(0, 20);
    const mealItems = playableUnits
      .filter((u) => getUnitViewingContexts(u).includes('meal_companion'))
      .sort((a, b) => {
        const aSingle = a.orderedArc.length <= 1 ? 0 : 1;
        const bSingle = b.orderedArc.length <= 1 ? 0 : 1;
        if (aSingle !== bSingle) return aSingle - bSingle;
        return a.entryEpisode.global_number - b.entryEpisode.global_number;
      })
      .slice(0, 20);
    const talkItems = playableUnits
      .filter((u) => getUnitFormats(u).includes('talk_studio'))
      .slice(0, 20);

    return [
      {
        testId: 'rail-chase',
        title: '추격전 · 두뇌 심리전',
        subtitle: '꼬리에 꼬리를 무는 무한도전 레전드 심리전',
        items: chaseItems,
        onSeeAll: () => {
          navigateToSpecialsWithFilter({ format: 'chase' });
        },
      },
      {
        testId: 'rail-music',
        title: '가요제 · 레전드 무대',
        subtitle: '2년마다 돌아온 역대급 음악 축제',
        items: musicItems,
        onSeeAll: () => {
          navigateToSpecialsWithFilter({ format: 'music_festival' });
        },
      },
      {
        testId: 'rail-sitcom',
        title: '무한상사 · 상황극 콩트',
        subtitle: '직장인 공감과 B급 병맛 코미디의 정점',
        items: sitcomItems,
        onSeeAll: () => {
          navigateToSpecialsWithFilter({ format: 'sitcom_skit' });
        },
      },
      {
        testId: 'rail-long-travel',
        title: '장기 도전 · 해외 특집',
        subtitle: '몸과 마음을 갈아 넣은 장기 프로젝트와 원정기',
        items: longTravelItems,
        onSeeAll: () => {
          navigateToSpecialsWithFilter({ format: 'long_project,travel_variety' });
        },
      },
      {
        testId: 'rail-meal',
        title: '밥친구 · 가볍게 보는 1화',
        subtitle: '부담 없이 틀어두고 웃기 좋은 단편 회차',
        items: mealItems,
        onSeeAll: () => {
          setSharedQuery('');
          setSharedFormat('');
          setSharedMood('');
          setSharedOnlyFullAvailable(false);
          setEpisodeYear(null);
          setEpisodeEraId('');
          setEpisodeSort('chronological');
          setActiveTab('episodes');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        },
      },
      {
        testId: 'rail-talk',
        title: '스튜디오 · 토크 레전드',
        subtitle: '여섯 남자의 입담과 즉흥 케미가 폭발하는 회차',
        items: talkItems,
        onSeeAll: () => {
          navigateToSpecialsWithFilter({ format: 'talk_studio' });
        },
      },
    ].filter((rail) => rail.items.length > 0);
  }, [navigateToSpecialsWithFilter, playableUnits]);

  const { crossTabEpisodeMatches, crossTabSpecialMatches } = useMemo(() => {
    const q = sharedQuery.trim().toLowerCase();
    if (!dataset || !q) {
      return { crossTabEpisodeMatches: 0, crossTabSpecialMatches: 0 };
    }

    const spMap = new Map(dataset.specials.map((s) => [s.special_id, s]));
    let epMatches = 0;
    for (const ep of dataset.episodes) {
      if (sharedOnlyFullAvailable && !isOriginalFullPlayable(ep.youtube.availability_status)) {
        continue;
      }
      const spTitle = ep.special_id ? (spMap.get(ep.special_id)?.title_ko ?? '') : '';
      const score = scoreSearchMatch(q, {
        title: ep.title_ko,
        titleEn: ep.title_en,
        specialTitle: spTitle,
        episodeNumbers: [ep.episode_number],
        globalNumber: ep.global_number,
        cast: ep.cast_members,
        guests: ep.guests,
        locations: ep.filming_locations,
        synopsis: ep.synopsis_ko,
        airDate: ep.air_date,
      });
      if (score > 0) epMatches += 1;
    }

    const spMatches = countMatchingSpecialsForScope(
      dataset,
      'all',
      {
        query: sharedQuery,
        eraId: '',
        year: null,
        format: '',
        mood: '',
        onlyFullAvailable: sharedOnlyFullAvailable,
      },
      'all'
    );

    return { crossTabEpisodeMatches: epMatches, crossTabSpecialMatches: spMatches };
  }, [dataset, sharedOnlyFullAvailable, sharedQuery]);

  const handleUrlModeChange = (nextMode: YouTubeUrlMode) => {
    setUrlMode(nextMode);
    try {
      window.localStorage.setItem(URL_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage access failures
    }
  };

  const handleCloseDetailModal = useCallback(() => {
    setDetailEpisode(null);
  }, []);

  const handleCloseGuideModal = useCallback(() => {
    setGuideModalOpen(false);
  }, []);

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

  const handleSearchChange = (q: string) => {
    setSharedQuery(q);
    if (q.trim().length > 0 && (activeTab === 'home' || activeTab === 'random')) {
      setActiveTab('specials');
    }
    if (!specialScopeLocked) {
      if (q.trim().length > 0) {
        setSpecialScope(
          resolveScopeWithFallback(
            {
              query: q,
              eraId: specialEraId,
              format: sharedFormat,
              mood: sharedMood,
              onlyFullAvailable: sharedOnlyFullAvailable,
              seriesGroup: specialSeriesGroup,
            },
            false
          )
        );
      } else {
        setSpecialScope('multi');
      }
    }
  };

  const handleSpecialsFiltersChange = (next: BrowseFilterState) => {
    setSharedQuery(next.query);
    setSharedFormat(next.format);
    setSharedMood(next.mood);
    setSharedOnlyFullAvailable(next.onlyFullAvailable);
    setSpecialEraId(next.eraId);
    setSpecialSort(next.sort);

    if (isDefaultSpecialReset(next) && specialSeriesGroupRef.current === 'all') {
      setSpecialScopeLocked(false);
      setSpecialScope('multi');
      return;
    }

    if (next.specialScope !== specialScope) {
      setSpecialScopeLocked(true);
      setSpecialScope(next.specialScope);
    }
  };

  const handleEpisodesFiltersChange = (next: BrowseFilterState) => {
    setSharedQuery(next.query);
    setSharedFormat(next.format);
    setSharedMood(next.mood);
    setSharedOnlyFullAvailable(next.onlyFullAvailable);
    setEpisodeYear(next.year);
    setEpisodeEraId(next.eraId);
    setEpisodeSort(next.sort);
  };

  const handleShuffleHero = () => {
    const bag = heroBagRef.current ?? initialHeroBag;
    if (bag) {
      heroBagRef.current = bag;
      const next = bag.next();
      if (next) {
        setHeroUnit(next);
      }
    }
  };

  const handleHeaderShufflePick = () => {
    handleShuffleHero();
    setActiveTab('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectFilterFromModal = (filter: { format?: string; mood?: string }) => {
    setDetailEpisode(null);
    navigateToSpecialsWithFilter({
      format: filter.format ?? '',
      mood: filter.mood ?? '',
    });
  };

  const handleSelectSpecialFromModal = (special: Special) => {
    if (!dataset) return;
    const entryEp = getEntryEpisodeForSpecial(special, dataset);
    if (entryEp) {
      setDetailEpisode(entryEp);
    } else {
      setDetailEpisode(null);
      navigateToSpecialsWithFilter({ query: special.title_ko });
    }
  };

  const selectedContext = useMemo(() => {
    if (!dataset || !detailEpisode) return null;
    const era = getEraById(detailEpisode.era_id, dataset);
    const special = detailEpisode.special_id
      ? getSpecialById(detailEpisode.special_id, dataset)
      : undefined;
    const specialEpisodes = special ? getEpisodesForSpecial(special.special_id, dataset) : [];
    const specialPlaylist = special?.playlist_id
      ? getPlaylistById(special.playlist_id, dataset)
      : undefined;
    const prevEpisode = detailEpisode.relations.prev_episode_id
      ? getEpisodeById(detailEpisode.relations.prev_episode_id, dataset)
      : undefined;
    const nextEpisode = detailEpisode.relations.next_episode_id
      ? getEpisodeById(detailEpisode.relations.next_episode_id, dataset)
      : undefined;
    const relatedSpecials = detailEpisode.relations.related_special_ids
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
  }, [dataset, detailEpisode]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] text-center space-y-4">
          <img
            src="./brand/mudo-logo.png"
            alt="무한도전 공식 로고"
            className="h-20 w-auto mx-auto object-contain"
          />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black tracking-widest">
            MUDOFLIX
          </div>
          <p className="text-[15px] font-extrabold text-white">
            무한도전 616화 아카이브를 불러오는 중입니다
          </p>
          <p className="text-[12px] text-[#B3B3B3]">
            2005–2018 무한도전 전 회차와 공식 YouTube 원본 인덱스를 준비하고 있습니다.
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !dataset) {
    return (
      <div className="min-h-screen bg-[#141414] flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] rounded-xl bg-[#181818] p-6 text-center space-y-3 shadow-2xl">
          <h1 className="text-[16px] font-extrabold text-white">데이터를 불러오지 못했습니다</h1>
          <p className="text-[12px] text-[#B3B3B3] leading-relaxed">
            {loadError ?? 'data/*.json 파일을 확인해 주세요.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchDataset(true)}
            className="w-full min-h-[44px] rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-extrabold transition-colors cursor-pointer"
          >
            다시 불러오기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#141414] text-white flex flex-col">
      <NetflixHeader
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={sharedQuery}
        onSearchChange={handleSearchChange}
        onShufflePick={handleHeaderShufflePick}
        urlMode={urlMode}
        onOpenYouTubeGuide={handleOpenYouTubeGuide}
      />

      <main className="flex-1 pb-20 md:pb-12">
        {activeTab === 'home' && (
          <div className="space-y-8 sm:space-y-10">
            {activeHeroUnit && (
              <HeroBillboard
                unit={activeHeroUnit}
                dataset={dataset}
                urlMode={urlMode}
                onOpenDetail={setDetailEpisode}
                onOpenQueueSheet={handleOpenQueueSheet}
                onShuffleNext={handleShuffleHero}
              />
            )}

            {top10Units.length > 0 && (
              <div className="lg:-mt-6 relative z-10">
                <Top10Rail
                  title="오늘의 무도 TOP 10"
                  items={top10Units}
                  dataset={dataset}
                  urlMode={urlMode}
                  onOpenDetail={setDetailEpisode}
                  onOpenQueueSheet={handleOpenQueueSheet}
                />
              </div>
            )}

            <div className="space-y-8 sm:space-y-10">
              {themedRails.map((rail) => (
                <ContentRail
                  key={rail.testId}
                  testId={rail.testId}
                  title={rail.title}
                  subtitle={rail.subtitle}
                  items={rail.items}
                  dataset={dataset}
                  urlMode={urlMode}
                  onOpenDetail={setDetailEpisode}
                  onOpenQueueSheet={handleOpenQueueSheet}
                  onSeeAll={rail.onSeeAll}
                />
              ))}
            </div>

            <ArchiveAtlasSection
              dataset={dataset}
              urlMode={urlMode}
              onOpenDetail={setDetailEpisode}
              onOpenQueueSheet={handleOpenQueueSheet}
              onSelectYearFilter={(year) => {
                setSharedQuery('');
                setSharedFormat('');
                setSharedMood('');
                setSharedOnlyFullAvailable(false);
                setEpisodeYear(year);
                setEpisodeEraId('');
                setEpisodeSort('chronological');
                setActiveTab('episodes');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </div>
        )}

        {activeTab === 'specials' && (
          <BrowseGridView
            dataset={dataset}
            mode="specials"
            filters={specialsFilters}
            urlMode={urlMode}
            onFiltersChange={handleSpecialsFiltersChange}
            onOpenDetail={setDetailEpisode}
            onOpenQueueSheet={handleOpenQueueSheet}
            seriesGroup={specialSeriesGroup}
            onSeriesGroupChange={(nextGroup) => {
              specialSeriesGroupRef.current = nextGroup;
              setSpecialSeriesGroup(nextGroup);
              if (
                nextGroup === 'all' &&
                !sharedQuery &&
                !sharedFormat &&
                !sharedMood &&
                !specialEraId &&
                !sharedOnlyFullAvailable
              ) {
                setSpecialScopeLocked(false);
              }
            }}
            onSwitchMode={(nextMode) => {
              setActiveTab(nextMode);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            otherTabMatchCount={crossTabEpisodeMatches}
          />
        )}

        {activeTab === 'episodes' && (
          <BrowseGridView
            dataset={dataset}
            mode="episodes"
            filters={episodesFilters}
            urlMode={urlMode}
            onFiltersChange={handleEpisodesFiltersChange}
            onOpenDetail={setDetailEpisode}
            onOpenQueueSheet={handleOpenQueueSheet}
            onSwitchMode={(nextMode) => {
              setActiveTab(nextMode);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            otherTabMatchCount={crossTabSpecialMatches}
          />
        )}

        {activeTab === 'random' && (
          <InstantRandomView
            dataset={dataset}
            urlMode={urlMode}
            onOpenDetail={setDetailEpisode}
            onOpenQueueSheet={handleOpenQueueSheet}
          />
        )}
      </main>

      {/* Minimal Clean Netflix Footer */}
      <footer className="px-4 sm:px-8 lg:px-12 py-8 border-t border-white/8 text-[#808080] text-[12px] pb-24 md:pb-10">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="font-semibold text-[#B3B3B3]">
            MUDOFLIX · 무한도전 2005–2018 원본 YouTube 재생 아카이브
          </p>
          <p className="tabular-nums">
            총 {dataset.episodes.length}화 · {dataset.specials.length}개 특집 · 원본 무편집 연결
          </p>
        </div>
      </footer>

      {/* Netflix Episode / Special Detail Modal */}
      {detailEpisode && selectedContext && (
        <DetailModal
          episode={detailEpisode}
          dataset={dataset}
          era={selectedContext.era}
          special={selectedContext.special}
          specialEpisodes={selectedContext.specialEpisodes}
          specialPlaylist={selectedContext.specialPlaylist}
          prevEpisode={selectedContext.prevEpisode}
          nextEpisode={selectedContext.nextEpisode}
          relatedSpecials={selectedContext.relatedSpecials}
          urlMode={urlMode}
          disableEscape={guideModalOpen}
          onClose={handleCloseDetailModal}
          onSelectEpisode={setDetailEpisode}
          onSelectSpecial={handleSelectSpecialFromModal}
          onSelectFilter={handleSelectFilterFromModal}
          onOpenQueueSheet={handleOpenQueueSheet}
        />
      )}

      {/* Mobile YouTube Guide + >50-Video Batch Queue Sheet */}
      <YouTubeGuideModal
        isOpen={guideModalOpen}
        onClose={handleCloseGuideModal}
        urlMode={urlMode}
        onUrlModeChange={handleUrlModeChange}
        activePlan={modalPlan}
        activePlanTitle={modalPlanTitle}
        initialView={modalInitialView}
      />
    </div>
  );
}
