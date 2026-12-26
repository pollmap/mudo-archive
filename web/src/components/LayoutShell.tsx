import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  BarChart3,
  Compass,
  GitBranch,
  Home,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { YouTubeUrlMode } from '../types/archive';
import { MudoEmblem } from './BrandAssets';

export type NavTab = 'home' | 'explore' | 'taste' | 'progress';

export interface LayoutShellProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  urlMode: YouTubeUrlMode;
  onOpenYouTubeGuide: () => void;
  watchedCount: number;
  totalCount: number;
  bookmarkedCount: number;
  onOpenOntology?: () => void;
  isOntologyActive?: boolean;
  quickSearchQuery?: string;
  onQuickSearchSubmit?: (query: string) => void;
  children: ReactNode;
}

export default function LayoutShell({
  activeTab,
  onTabChange,
  urlMode,
  onOpenYouTubeGuide,
  watchedCount,
  totalCount,
  bookmarkedCount,
  onOpenOntology,
  isOntologyActive = false,
  quickSearchQuery = '',
  onQuickSearchSubmit,
  children,
}: LayoutShellProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(quickSearchQuery);

  useEffect(() => {
    setSearchDraft(quickSearchQuery ?? '');
  }, [quickSearchQuery]);

  const handleSearchFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (onQuickSearchSubmit) {
      onQuickSearchSubmit(searchDraft.trim());
    } else {
      onTabChange('explore');
    }
    setMobileSearchOpen(false);
  };

  const handleClearSearch = () => {
    setSearchDraft('');
    if (onQuickSearchSubmit) {
      onQuickSearchSubmit('');
    }
  };

  const desktopNavItems: Array<{
    id: string;
    label: string;
    icon: typeof Home;
    isActive: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      label: '홈',
      icon: Home,
      isActive: activeTab === 'home',
      onClick: () => onTabChange('home'),
    },
    {
      id: 'explore',
      label: '특집·탐색',
      icon: Compass,
      isActive: activeTab === 'explore' && !isOntologyActive,
      onClick: () => onTabChange('explore'),
    },
    {
      id: 'ontology',
      label: 'X축 맵',
      icon: GitBranch,
      isActive: activeTab === 'explore' && isOntologyActive,
      onClick: () => {
        if (onOpenOntology) {
          onOpenOntology();
        } else {
          onTabChange('explore');
        }
      },
    },
    {
      id: 'taste',
      label: '취향 추천',
      icon: Sparkles,
      isActive: activeTab === 'taste',
      onClick: () => onTabChange('taste'),
    },
    {
      id: 'progress',
      label: '내 기록',
      icon: BarChart3,
      isActive: activeTab === 'progress',
      onClick: () => onTabChange('progress'),
    },
  ];

  const mobileNavItems: Array<{
    id: string;
    testId: string;
    label: string;
    icon: typeof Home;
    isActive: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      testId: 'nav-tab-home',
      label: '홈',
      icon: Home,
      isActive: activeTab === 'home',
      onClick: () => onTabChange('home'),
    },
    {
      id: 'explore',
      testId: 'nav-tab-explore',
      label: '탐색',
      icon: Compass,
      isActive: activeTab === 'explore' && !isOntologyActive,
      onClick: () => onTabChange('explore'),
    },
    {
      id: 'ontology',
      testId: 'nav-tab-ontology',
      label: 'X축 맵',
      icon: GitBranch,
      isActive: activeTab === 'explore' && isOntologyActive,
      onClick: () => {
        if (onOpenOntology) {
          onOpenOntology();
        } else {
          onTabChange('explore');
        }
      },
    },
    {
      id: 'taste',
      testId: 'nav-tab-taste',
      label: '취향',
      icon: Sparkles,
      isActive: activeTab === 'taste',
      onClick: () => onTabChange('taste'),
    },
    {
      id: 'progress',
      testId: 'nav-tab-progress',
      label: '내 기록',
      icon: BarChart3,
      isActive: activeTab === 'progress',
      onClick: () => onTabChange('progress'),
    },
  ];

  return (
    <div className="min-h-screen w-full bg-[#141414] text-white flex flex-col overflow-x-clip">
      {/* Sticky MUDOFLIX OTT Cinema Header */}
      <header className="sticky top-0 z-30 bg-[#141414]/90 backdrop-blur-md border-b border-white/10">
        <div className="h-[2px] w-full mudo-masthead-rule" aria-hidden="true" />
        <div className="w-full max-w-[1280px] mx-auto px-3 sm:px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Official Mudo Logo Lockup */}
          <button
            type="button"
            onClick={() => onTabChange('home')}
            className="min-w-0 flex items-center gap-2 sm:gap-2.5 text-left group focus:outline-none"
            aria-label="무한도전 아카이브 홈으로 이동"
          >
            <MudoEmblem
              size={34}
              className="h-8 sm:h-9 md:h-10 w-auto transition-transform group-hover:scale-[1.03]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[14px] md:text-[15px] font-black tracking-tight text-white truncate">
                  무도
                </span>
                <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black tracking-wider leading-none shrink-0">
                  N
                </span>
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white/10 text-[#F5C518] text-[10px] font-extrabold tracking-tight tabular-nums shrink-0">
                  ARCHIVE {totalCount}
                </span>
              </div>
              <p className="hidden min-[380px]:block text-[10.5px] text-[#B3B3B3] truncate tabular-nums">
                완료 {watchedCount}/{totalCount} · 찜 {bookmarkedCount}
              </p>
            </div>
          </button>

          {/* Desktop Inline OTT Navigation */}
          <nav
            aria-label="데스크톱 주 메뉴"
            className="hidden md:flex items-center gap-1 h-full"
          >
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  aria-current={item.isActive ? 'page' : undefined}
                  className={`relative h-full px-3.5 flex items-center gap-1.5 text-[13.5px] transition-colors whitespace-nowrap ${
                    item.isActive
                      ? 'text-white font-extrabold'
                      : 'text-[#B3B3B3] font-medium hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      item.isActive ? 'text-[#E50914] stroke-[2.4]' : 'stroke-[1.9]'
                    }`}
                  />
                  <span>{item.label}</span>
                  {item.isActive && (
                    <span
                      className="absolute bottom-0 left-3 right-3 h-[2.5px] rounded-t-full bg-[#E50914]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls: Quick Search + YouTube Mode */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onQuickSearchSubmit && (
              <>
                <form
                  onSubmit={handleSearchFormSubmit}
                  className="hidden md:flex items-center relative w-48 lg:w-56"
                >
                  <Search className="w-3.5 h-3.5 text-[#8E8E8E] absolute left-3 pointer-events-none" />
                  <input
                    type="search"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="특집 · 멤버 · 회차 검색"
                    aria-label="빠른 검색"
                    data-testid="header-quick-search-input"
                    className="w-full h-9 pl-8 pr-7 rounded-full bg-[#232323] border border-white/12 text-[12px] text-white placeholder:text-[#8E8E8E] focus:outline-none focus:border-white/35"
                  />
                  {searchDraft && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="검색어 지우기"
                      className="absolute right-2.5 text-[#8E8E8E] hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>

                <button
                  type="button"
                  onClick={() => setMobileSearchOpen((prev) => !prev)}
                  aria-label={mobileSearchOpen ? '빠른 검색 닫기' : '빠른 검색 열기'}
                  aria-expanded={mobileSearchOpen}
                  data-testid="mobile-search-toggle-btn"
                  className="md:hidden min-h-[38px] min-w-[38px] rounded-full bg-[#232323] border border-white/12 text-[#B3B3B3] hover:text-white flex items-center justify-center shrink-0 transition"
                >
                  {mobileSearchOpen ? (
                    <X className="w-4 h-4" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onOpenYouTubeGuide}
              data-testid="open-youtube-guide-btn"
              aria-label="YouTube 연결 설정 및 가이드 열기"
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-full bg-[#232323] border border-white/15 text-white hover:bg-[#2E2E2E] active:scale-[0.98] flex items-center gap-1.5 shrink-0 transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
              <span className="text-[11.5px] sm:text-[12px] font-bold whitespace-nowrap">
                {urlMode === 'android_intent' ? 'Intent' : 'YT 연결'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Expandable 1-Line Search Bar */}
        {onQuickSearchSubmit && mobileSearchOpen && (
          <form
            onSubmit={handleSearchFormSubmit}
            className="md:hidden px-3 pb-2.5 pt-1 border-t border-white/10 bg-[#141414] flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#8E8E8E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="특집명, 멤버, 회차 검색..."
                aria-label="모바일 빠른 검색"
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#232323] border border-white/15 text-[12.5px] text-white placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[36px] px-3 rounded-lg bg-[#E50914] text-white text-[12px] font-bold shrink-0"
            >
              검색
            </button>
          </form>
        )}
      </header>

      {/* Responsive Dark OTT Main Canvas */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-3 sm:px-4 md:px-6 pt-3 sm:pt-4 md:pt-6 pb-24 md:pb-12 min-w-0">
        {children}
      </main>

      {/* Mobile Fixed Bottom 5-Tab Navigation (320px overflow-safe) */}
      <nav
        aria-label="주 메뉴"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#141414]/95 backdrop-blur-md border-t border-white/10 safe-bottom-nav"
      >
        <div className="grid grid-cols-5 px-1 pt-1 max-w-[540px] mx-auto">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                data-testid={item.testId}
                aria-current={item.isActive ? 'page' : undefined}
                className={`min-h-[50px] min-w-0 w-full flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors relative px-0.5 ${
                  item.isActive
                    ? 'text-white font-extrabold'
                    : 'text-[#8E8E8E] font-medium hover:text-[#B3B3B3]'
                }`}
              >
                {item.isActive && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2.5px] rounded-b-full bg-[#E50914]"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  className={`w-[18px] h-[18px] ${
                    item.isActive ? 'text-[#E50914] stroke-[2.4]' : 'stroke-[1.8]'
                  }`}
                />
                <span className="text-[10.5px] leading-tight truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
