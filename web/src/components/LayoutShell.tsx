import type { ReactNode } from 'react';
import { BarChart3, Compass, Home, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { YouTubeUrlMode } from '../types/archive';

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
    <div className="min-h-screen w-full bg-[#EAE7DF] flex justify-center">
      <div className="relative w-full max-w-[430px] min-h-screen bg-[#F6F5F0] text-[#141519] flex flex-col sm:border-x sm:border-[#E4E1D8] overflow-x-clip">
        {/* Top Editorial Header */}
        <header className="sticky top-0 z-30 bg-[#F6F5F0]/95 backdrop-blur-sm border-b border-[#E4E1D8] px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-lg bg-[#1B2E59] text-white flex flex-col items-center justify-center shrink-0 border border-[#142244]"
              aria-hidden="true"
            >
              <span className="text-[11px] font-extrabold tracking-tight leading-none">무도</span>
              <span className="mt-1 w-4 h-1 rounded-full bg-[#F4B400]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-[15px] font-bold tracking-tight text-[#141519] truncate">
                  무한도전 아카이브
                </h1>
                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#E9EEF7] text-[#1B2E59] tabular-nums shrink-0">
                  {totalCount}화
                </span>
              </div>
              <p className="text-[11px] text-[#5A5D66] truncate tabular-nums">
                완료 {watchedCount}/{totalCount} · 찜 {bookmarkedCount} · 원본 직결
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenYouTubeGuide}
            data-testid="open-youtube-guide-btn"
            aria-label="YouTube 연결 설정 및 가이드 열기"
            className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E1D8] hover:border-[#1B2E59]/40 active:bg-[#EDEAE1] flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#1B2E59]" />
            <span className="text-[12px] font-semibold text-[#141519]">
              {urlMode === 'android_intent' ? 'Intent' : 'YT 연결'}
            </span>
          </button>
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 px-4 pt-3.5 pb-24 w-full min-w-0">
          {children}
        </main>

        {/* Bottom 4-Tab Fixed Navigation */}
        <nav
          aria-label="주 메뉴"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-white/95 backdrop-blur-sm border-t border-[#E4E1D8] safe-bottom-nav"
        >
          <div className="grid grid-cols-4 px-1 pt-1">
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
                      ? 'text-[#1B2E59] font-bold'
                      : 'text-[#5A5D66] font-medium hover:text-[#141519]'
                  }`}
                >
                  {isActive && (
                    <span
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[#F4B400]"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className={`w-[19px] h-[19px] ${isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                  <span className="text-[11px] leading-tight">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
