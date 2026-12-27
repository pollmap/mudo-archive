import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Dices, Film, Home, Search, SlidersHorizontal, X } from 'lucide-react';
import type { NavTab, YouTubeUrlMode } from '../types/archive';
import { MudoEmblem } from './BrandAssets';

export interface NetflixHeaderProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onShufflePick: () => void;
  urlMode: YouTubeUrlMode;
  onOpenYouTubeGuide: () => void;
}

const DESKTOP_TABS: Array<{ id: NavTab; label: string; testId: string }> = [
  { id: 'home', label: '홈', testId: 'nav-tab-home' },
  { id: 'specials', label: '특집', testId: 'nav-tab-specials' },
  { id: 'episodes', label: '전체 회차', testId: 'nav-tab-episodes' },
  { id: 'random', label: '랜덤', testId: 'nav-tab-random' },
];

const MOBILE_TABS: Array<{
  id: NavTab;
  label: string;
  testId: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: '홈', testId: 'mobile-nav-tab-home', icon: Home },
  { id: 'specials', label: '특집', testId: 'mobile-nav-tab-specials', icon: Clapperboard },
  { id: 'episodes', label: '전 회차', testId: 'mobile-nav-tab-episodes', icon: Film },
  { id: 'random', label: '랜덤', testId: 'mobile-nav-tab-random', icon: Dices },
];

export function NetflixHeader({
  activeTab,
  onTabChange,
  searchQuery,
  onSearchChange,
  onShufflePick,
  urlMode,
  onOpenYouTubeGuide,
}: NetflixHeaderProps) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [diceTick, setDiceTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
    };
  }, []);

  const isSearchExpanded = searchOpen || searchQuery.length > 0;

  useEffect(() => {
    if (!searchOpen) return;
    const handleOutsidePointer = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (
        searchContainerRef.current &&
        target instanceof Node &&
        !searchContainerRef.current.contains(target)
      ) {
        setSearchOpen(false);
        inputRef.current?.blur();
      }
    };
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer, { passive: true });
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [searchOpen]);

  const handleOpenSearch = () => {
    setSearchOpen(true);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
  };

  const handleCloseSearch = () => {
    setSearchOpen(false);
    inputRef.current?.blur();
  };

  const handleClearSearch = () => {
    onSearchChange('');
    if (searchOpen) {
      inputRef.current?.focus();
    }
  };

  const handleShuffleClick = () => {
    setDiceTick((prev) => prev + 1);
    onShufflePick();
  };

  const headerPositionClass =
    activeTab === 'home' ? 'fixed top-0 left-0 right-0 z-40' : 'sticky top-0 z-40';

  const headerBgClass = isScrolled
    ? 'bg-[#141414]/95 backdrop-blur-md border-b border-[rgba(245,242,235,0.10)] shadow-[0_8px_24px_rgba(0,0,0,0.55)]'
    : 'bg-gradient-to-b from-black/85 via-black/45 to-transparent';

  return (
    <>
      <header
        data-testid="netflix-header"
        data-scrolled={isScrolled ? 'true' : 'false'}
        className={`${headerPositionClass} transition-all duration-300 ${headerBgClass}`}
      >
        <div className="relative w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Editorial Brand Lockup + Hairline Divider + Desktop Inline Nav */}
          <div className="flex items-center gap-3.5 lg:gap-6 min-w-0">
            <button
              type="button"
              onClick={() => onTabChange('home')}
              className="flex items-center gap-2 shrink-0 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/60 rounded"
              aria-label="무도플릭스 홈으로 이동"
            >
              <MudoEmblem
                size={30}
                variant="editorial"
                className="h-7 sm:h-8 w-auto transition-transform duration-200 group-hover:scale-[1.03]"
              />
              <span className="hidden min-[380px]:inline text-[15.5px] sm:text-[17.5px] font-black tracking-tight text-[#F5F2EB] whitespace-nowrap">
                무도플릭스
              </span>
            </button>

            <span
              aria-hidden="true"
              className="hidden md:block h-4 w-px bg-[rgba(245,242,235,0.16)] shrink-0"
            />

            <nav aria-label="데스크톱 주 메뉴" className="hidden md:flex items-center gap-5">
              {DESKTOP_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={tab.testId}
                    onClick={() => onTabChange(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`text-[14px] whitespace-nowrap transition-colors duration-150 py-1 cursor-pointer ${
                      isActive
                        ? 'text-[#F5F2EB] font-bold'
                        : 'text-[#B3B3B3] hover:text-[#F5F2EB] font-medium'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Animated Expandable Search + 1-Click Shuffle + YT Mode */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div
              ref={searchContainerRef}
              className={`flex items-center transition-all duration-300 ${
                isSearchExpanded
                  ? 'max-sm:absolute max-sm:inset-x-3 max-sm:top-1/2 max-sm:-translate-y-1/2 max-sm:z-20 bg-[#141414]/95 border border-white/75 rounded-[4px] h-9 px-2.5 sm:w-[230px] lg:w-[270px]'
                  : 'relative h-9'
              }`}
            >
              <button
                type="button"
                data-testid="header-search-toggle"
                onClick={() => {
                  if (isSearchExpanded && !searchQuery) {
                    handleCloseSearch();
                  } else {
                    handleOpenSearch();
                  }
                }}
                aria-label={isSearchExpanded ? '검색창 닫기' : '검색창 열기'}
                aria-expanded={isSearchExpanded}
                className="w-8 h-8 flex items-center justify-center text-white hover:text-[#B3B3B3] transition-colors shrink-0 rounded"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>

              <input
                ref={inputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    handleCloseSearch();
                  }
                }}
                placeholder="특집, 회차, 출연진 검색"
                aria-label="특집, 회차, 출연진 검색"
                data-testid="header-search-input"
                tabIndex={isSearchExpanded ? 0 : -1}
                className={`bg-transparent text-[13px] text-white placeholder:text-[#808080] focus:outline-none transition-all duration-300 ${
                  isSearchExpanded
                    ? 'flex-1 min-w-0 ml-1.5 opacity-100'
                    : 'w-0 opacity-0 pointer-events-none p-0 border-0'
                }`}
              />

              {isSearchExpanded && (
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery) {
                      handleClearSearch();
                    } else {
                      handleCloseSearch();
                    }
                  }}
                  aria-label={searchQuery ? '검색어 지우기' : '검색창 닫기'}
                  data-testid="header-search-clear"
                  className="w-7 h-7 flex items-center justify-center text-[#B3B3B3] hover:text-white shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="header-shuffle-btn"
              onClick={handleShuffleClick}
              aria-label="즉시 랜덤 셔플"
              title="즉시 랜덤 셔플"
              className="h-9 px-2.5 sm:px-3 rounded-[4px] bg-white/10 hover:bg-white/20 text-white text-[12.5px] font-bold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Dices
                key={diceTick}
                className={`w-4 h-4 text-white shrink-0 ${diceTick > 0 ? 'nf-dice-spin' : ''}`}
              />
              <span className="hidden lg:inline whitespace-nowrap">셔플</span>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 연결 설정 및 가이드 열기"
              className="h-9 px-2.5 sm:px-3 rounded-[4px] bg-[#232323]/90 hover:bg-[#333333] border border-white/15 text-white text-[12px] font-bold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
              <span className="whitespace-nowrap">
                {urlMode === 'android_intent' ? 'Intent' : 'HTTPS'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="모바일 주 메뉴"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 bg-[#141414]/95 backdrop-blur-md border-t border-white/10 safe-bottom-nav"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={tab.testId}
              onClick={() => onTabChange(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] min-w-0 flex flex-col items-center justify-center gap-1 px-1 transition-colors relative ${
                isActive ? 'text-white font-bold' : 'text-[#808080] hover:text-[#B3B3B3] font-medium'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2px] bg-[#E50914] rounded-b-full"
                />
              )}
              <Icon
                className={`w-[18px] h-[18px] ${
                  isActive ? 'text-white stroke-[2.3]' : 'stroke-[1.8]'
                }`}
              />
              <span className="text-[10.5px] leading-none truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}

export default NetflixHeader;
