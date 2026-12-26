import type { ReactNode } from 'react';
import { BarChart3, Compass, Home, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { YouTubeUrlMode } from '../types/archive';
import { MudoEmblem } from './BrandAssets';

export type NavTab = 'home' | 'explore' | 'taste' | 'progress';

interface LayoutShellProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  urlMode: YouTubeUrlMode;
  onOpenYouTubeGuide: () => void;
  watchedCount: number;
  totalCount: number;
  bookmarkedCount: number;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: '홈', icon: Home },
  { id: 'explore', label: '탐색', icon: Compass },
  { id: 'taste', label: '취향', icon: Sparkles },
  { id: 'progress', label: '내 기록', icon: BarChart3 },
];

export default function LayoutShell({
  activeTab,
  onTabChange,
  urlMode,
  onOpenYouTubeGuide,
  watchedCount,
  totalCount,
  bookmarkedCount,
  children,
}: LayoutShellProps) {
  return (
    <div className="min-h-screen w-full bg-[#FAF8F2] text-[#231F20] flex flex-col overflow-x-clip">
      {/* Sticky Broadcast Editorial Masthead */}
      <header className="sticky top-0 z-30 bg-[#FAF8F2]/95 backdrop-blur-md border-b border-[#E4DFD3]">
        <div className="h-[3px] w-full mudo-masthead-rule" aria-hidden="true" />
        <div className="w-full max-w-[1220px] mx-auto px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-3">
          {/* Official Mudo Logo + Archive Identity */}
          <button
            type="button"
            onClick={() => onTabChange('home')}
            className="min-w-0 flex items-center gap-2.5 text-left group focus:outline-none"
            aria-label="무한도전 아카이브 홈으로 이동"
          >
            <MudoEmblem
              size={38}
              className="h-9 md:h-11 w-auto transition-transform group-hover:scale-[1.03]"
            />
            <div className="min-w-0 hidden min-[355px]:block">
              <div className="flex items-center gap-1.5">
                <h1 className="text-[14px] md:text-[15px] font-black tracking-tight text-[#231F20] truncate">
                  아카이브
                </h1>
                <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#231F20] text-[#FFCB05] tabular-nums shrink-0">
                  {totalCount}화
                </span>
              </div>
              <p className="text-[11px] text-[#665E60] truncate tabular-nums">
                2005–2018 · 완료 {watchedCount}/{totalCount} · 찜 {bookmarkedCount}
              </p>
            </div>
          </button>

          {/* Desktop Inline Navigation (hidden on mobile where bottom tab bar is active) */}
          <nav
            aria-label="데스크톱 주 메뉴"
            className="hidden md:flex items-center gap-1 h-full"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full px-4 flex items-center gap-1.5 text-[14px] transition-colors ${
                    isActive
                      ? 'text-[#231F20] font-extrabold'
                      : 'text-[#665E60] font-semibold hover:text-[#231F20]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  <span>{item.label}</span>
                  {isActive && (
                    <span
                      className="absolute bottom-0 left-3 right-3 h-[3px] rounded-t-full bg-[#FFCB05]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* YouTube Link Mode Button */}
          <button
            type="button"
            onClick={onOpenYouTubeGuide}
            data-testid="open-youtube-guide-btn"
            aria-label="YouTube 연결 설정 및 가이드 열기"
            className="min-h-[40px] px-3 py-1.5 rounded-full bg-[#231F20] text-[#FAF8F2] hover:bg-[#3A3335] active:scale-[0.98] flex items-center gap-1.5 shrink-0 transition"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#FFCB05]" />
            <span className="text-[12px] font-bold">
              {urlMode === 'android_intent' ? 'Intent' : 'YT 연결'}
            </span>
          </button>
        </div>
      </header>

      {/* Responsive Main Canvas (Mobile edge-to-edge -> Desktop wide 1220px editorial) */}
      <main className="flex-1 w-full max-w-[1220px] mx-auto px-4 md:px-6 pt-4 md:pt-6 pb-24 md:pb-12 min-w-0">
        {children}
      </main>

      {/* Mobile Fixed Bottom 4-Tab Navigation */}
      <nav
        aria-label="주 메뉴"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FAF8F2]/96 backdrop-blur-md border-t border-[#E4DFD3] safe-bottom-nav"
      >
        <div className="grid grid-cols-4 px-1 pt-1 max-w-[540px] mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                data-testid={`nav-tab-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[50px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors relative ${
                  isActive
                    ? 'text-[#231F20] font-extrabold'
                    : 'text-[#665E60] font-medium hover:text-[#231F20]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[#FFCB05]"
                    aria-hidden="true"
                  />
                )}
                <Icon className={`w-[19px] h-[19px] ${isActive ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                <span className="text-[11px] leading-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
