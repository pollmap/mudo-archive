import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  History,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import {
  exportWatchStateJson,
  getBookmarkedEpisodeIds,
  getEraCompletionStats,
  getOverallCompletionStats,
  importWatchStateJson,
} from '../lib/watchStore';
import { buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import { formatEpisodeNumberLabel } from './EpisodeCard';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

interface WatchProgressViewProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onToggleBookmark: (episodeId: string) => void;
  onImportWatchState: (next: WatchState) => void;
  onResetWatchState: () => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

export default function WatchProgressView({
  dataset,
  watchState,
  urlMode,
  onOpenDetail,
  onToggleBookmark,
  onImportWatchState,
  onResetWatchState,
  onOpenQueueSheet,
}: WatchProgressViewProps) {
  const [importText, setImportText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null);
  const [copiedBackup, setCopiedBackup] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const episodeById = useMemo(
    () => new Map(dataset.episodes.map((ep) => [ep.episode_id, ep])),
    [dataset.episodes]
  );

  const overall = useMemo(
    () => getOverallCompletionStats(watchState, dataset.episodes),
    [watchState, dataset.episodes]
  );

  const eraStats = useMemo(
    () => getEraCompletionStats(watchState, dataset.eras, dataset.episodes),
    [watchState, dataset.eras, dataset.episodes]
  );

  const bookmarkedEpisodes = useMemo(() => {
    return getBookmarkedEpisodeIds(watchState)
      .map((id) => episodeById.get(id))
      .filter((ep): ep is Episode => Boolean(ep));
  }, [watchState, episodeById]);

  const bookmarkedQueuePlan = useMemo(
    () => buildEpisodeQueuePlan(bookmarkedEpisodes, { labelPrefix: '찜 큐', urlMode }),
    [bookmarkedEpisodes, urlMode]
  );

  const recentHistory = useMemo(() => {
    const entries: Array<{ ep: Episode; status: 'watched' | 'in_progress'; ts: string }> = [];
    for (const [epId, rec] of Object.entries(watchState.episodes)) {
      if (rec.status === 'unwatched') continue;
      const ep = episodeById.get(epId);
      if (!ep) continue;
      entries.push({
        ep,
        status: rec.status,
        ts: rec.lastWatchedAt ?? '',
      });
    }
    entries.sort((a, b) => b.ts.localeCompare(a.ts));
    return entries.slice(0, 12);
  }, [watchState.episodes, episodeById]);

  const handleCopyJson = async () => {
    const json = exportWatchStateJson(watchState);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(json);
      } else {
        throw new Error('no clipboard');
      }
      setCopiedBackup(true);
      window.setTimeout(() => setCopiedBackup(false), 2000);
    } catch {
      setImportText(json);
      setFeedback({
        type: 'ok',
        message: '백업 JSON을 아래 입력창에 채웠습니다. 전체 선택해 복사하세요.',
      });
    }
  };

  const handleDownloadJson = () => {
    const json = exportWatchStateJson(watchState);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mudo-archive-watch-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback({ type: 'ok', message: '시청 기록 JSON 백업 파일을 저장했습니다.' });
  };

  const handleApplyImport = (rawText: string) => {
    try {
      const parsed = importWatchStateJson(rawText);
      onImportWatchState(parsed);
      setImportText('');
      setFeedback({
        type: 'ok',
        message: `복원 완료: 기록 ${Object.keys(parsed.episodes).length}화 · 찜 ${parsed.bookmarked.length}화`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        message: err instanceof Error ? err.message : 'JSON 복원 중 오류가 발생했습니다.',
      });
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleApplyImport(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const completionPct = Math.round(overall.completionRate * 1000) / 10;

  return (
    <div className="space-y-5 max-w-[920px] mx-auto" data-testid="progress-tab-view">
      {/* 1. Overall Completion Summary */}
      <section className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold text-[#B3B3B3]">내 정주행 현황</span>
            <h2
              data-testid="progress-overall-count"
              className="text-[20px] font-extrabold text-white tabular-nums mt-0.5"
            >
              완료 {overall.watchedCount} / {overall.totalCount}화
            </h2>
          </div>
          <span className="text-[15px] font-black px-2.5 py-1 rounded-lg bg-[#F5C518]/15 border border-[#F5C518]/40 text-[#F5C518] tabular-nums">
            {completionPct}%
          </span>
        </div>

        <div className="w-full h-2.5 rounded-full bg-[#2E2E2E] overflow-hidden">
          <div
            className="h-full bg-[#E50914] rounded-full transition-all"
            style={{ width: `${Math.min(100, completionPct)}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 text-center">
          <div className="rounded-xl bg-[#232323] border border-white/10 py-2 px-2">
            <p className="text-[11px] text-[#B3B3B3]">시청 중</p>
            <p className="text-[15px] font-extrabold text-white tabular-nums">
              {overall.inProgressCount}화
            </p>
          </div>
          <div className="rounded-xl bg-[#232323] border border-white/10 py-2 px-2">
            <p className="text-[11px] text-[#B3B3B3]">남은 회차</p>
            <p className="text-[15px] font-extrabold text-white tabular-nums">
              {overall.unwatchedCount}화
            </p>
          </div>
          <div className="rounded-xl bg-[#F5C518]/12 border border-[#F5C518]/35 py-2 px-2">
            <p className="text-[11px] text-[#F5C518]">찜한 화</p>
            <p className="text-[15px] font-extrabold text-[#F5C518] tabular-nums">
              {overall.bookmarkedCount}화
            </p>
          </div>
        </div>
      </section>

      {/* 2. Per-Era Completion Bars */}
      <section className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
        <h3 className="text-[14px] font-bold text-white">시대별 시청 진행률</h3>
        <div className="space-y-3">
          {eraStats.map((stat) => {
            const pct = Math.round(stat.completionRate * 100);
            return (
              <div key={stat.eraId} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-white truncate">{stat.nameKo}</span>
                  <span className="text-[#B3B3B3] font-semibold tabular-nums shrink-0">
                    {stat.watchedCount}/{stat.totalCount}화 ({pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#2E2E2E] overflow-hidden">
                  <div
                    className="h-full bg-[#46D369] rounded-full transition-all"
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Bookmarked Episodes & 1-Tap Play All */}
      <section
        data-testid="progress-bookmarks-section"
        className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="w-4 h-4 fill-[#F5C518] text-[#F5C518]" />
            <h3 className="text-[14px] font-bold text-white">찜한 에피소드 목록</h3>
          </div>
          <span className="text-[11px] font-semibold text-[#F5C518] tabular-nums">
            {bookmarkedEpisodes.length}화
          </span>
        </div>

        {bookmarkedEpisodes.length > 0 ? (
          <>
            <div className="flex items-center gap-2">
              {bookmarkedQueuePlan.isAvailable && bookmarkedQueuePlan.primaryUrl ? (
                bookmarkedQueuePlan.batches.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(
                        bookmarkedQueuePlan,
                        `찜한 화 전체 (${bookmarkedEpisodes.length}화)`
                      )
                    }
                    data-testid="progress-play-all-bookmarks-btn"
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">
                      찜한 화 전체 바로 재생 ({bookmarkedQueuePlan.totalVideos}편)
                    </span>
                  </button>
                ) : (
                  <a
                    href={bookmarkedQueuePlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="progress-play-all-bookmarks-link"
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">
                      찜한 화 전체 바로 재생 ({bookmarkedQueuePlan.totalVideos}편)
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  </a>
                )
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#232323] text-[#8E8E8E] text-[12px] font-semibold truncate"
                >
                  재생 가능한 YouTube 원본 없음
                </button>
              )}

              {bookmarkedQueuePlan.isAvailable && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenQueueSheet(
                      bookmarkedQueuePlan,
                      `찜한 화 전체 (${bookmarkedEpisodes.length}화)`
                    )
                  }
                  className="min-h-[44px] px-3 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white shrink-0 transition"
                >
                  큐 · 복사
                </button>
              )}
            </div>

            <div className="space-y-2">
              {bookmarkedEpisodes.map((ep) => {
                const thumb = getEpisodeThumbnailUrls(ep);
                return (
                  <div
                    key={ep.episode_id}
                    data-testid={`progress-bookmark-item-${ep.episode_id}`}
                    className="rounded-xl bg-[#232323] border border-white/10 p-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDetail(ep)}
                      className="min-w-0 flex-1 text-left min-h-[44px] flex items-center gap-2.5"
                    >
                      <ThumbnailImage
                        thumbnailUrl={thumb.thumbnailUrl}
                        hqThumbnailUrl={thumb.hqThumbnailUrl}
                        alt={`${ep.title_ko} 썸네일`}
                        badge={`${ep.global_number}화`}
                        placeholderTitle={ep.title_ko}
                        formatId={ep.ontology.format[0]}
                        eraId={ep.era_id}
                        compact
                        className="w-20 shrink-0 rounded-lg border border-white/10"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold text-[#F5C518] tabular-nums truncate">
                          {formatEpisodeNumberLabel(ep)} · {ep.air_date}
                        </p>
                        <p className="text-[13px] font-bold text-white truncate">{ep.title_ko}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(ep.episode_id)}
                      aria-label={`${ep.title_ko} 찜 해제`}
                      className="min-h-[44px] px-2.5 rounded-lg bg-[#181818] border border-white/15 hover:border-[#F5C518] text-[12px] font-semibold text-[#F5C518] shrink-0 transition"
                    >
                      해제
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <p className="text-[12px] text-[#8E8E8E]">
            찜한 에피소드가 없습니다. 탐색이나 홈에서 마음에 드는 회차를 찜해 보세요.
          </p>
        )}
      </section>

      {/* 4. Recent Watch History */}
      <section className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <History className="w-4 h-4 text-[#E50914]" />
          <h3 className="text-[14px] font-bold text-white">최근 시청 기록</h3>
        </div>

        {recentHistory.length > 0 ? (
          <div className="space-y-2">
            {recentHistory.map(({ ep, status, ts }) => {
              const thumb = getEpisodeThumbnailUrls(ep);
              return (
                <button
                  key={ep.episode_id}
                  type="button"
                  onClick={() => onOpenDetail(ep)}
                  className="w-full min-h-[48px] rounded-xl bg-[#232323] border border-white/10 hover:border-white/25 px-2.5 py-2 flex items-center justify-between gap-2.5 text-left transition"
                >
                  <ThumbnailImage
                    thumbnailUrl={thumb.thumbnailUrl}
                    hqThumbnailUrl={thumb.hqThumbnailUrl}
                    alt={`${ep.title_ko} 썸네일`}
                    badge={`${ep.global_number}화`}
                    placeholderTitle={ep.title_ko}
                    formatId={ep.ontology.format[0]}
                    eraId={ep.era_id}
                    compact
                    className="w-20 shrink-0 rounded-lg border border-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-[#B3B3B3] tabular-nums truncate">
                      {formatEpisodeNumberLabel(ep)}
                      {ts ? ` · ${ts.slice(0, 10)}` : ''}
                    </p>
                    <p className="text-[13px] font-bold text-white truncate">{ep.title_ko}</p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded shrink-0 ${
                      status === 'watched'
                        ? 'bg-[#46D369]/15 text-[#46D369]'
                        : 'bg-[#E50914]/20 text-[#F5C518]'
                    }`}
                  >
                    {status === 'watched' ? '완료' : '시청 중'}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-[12px] text-[#8E8E8E]">아직 기록된 시청 이력이 없습니다.</p>
        )}
      </section>

      {/* 5. Backup / Restore & Reset */}
      <section className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
        <div>
          <h3 className="text-[14px] font-bold text-white">시청 기록 백업 · 복원</h3>
          <p className="text-[11px] text-[#8E8E8E] mt-0.5">
            이 기기의 브라우저 저장소(localStorage)에 저장된 시청·찜 상태를 JSON으로 백업하거나 다른 기기로 옮깁니다.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDownloadJson}
            data-testid="export-json-download-btn"
            className="min-h-[44px] px-3 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white flex items-center justify-center gap-1.5 transition"
          >
            <Download className="w-4 h-4 text-[#F5C518]" />
            <span>JSON 파일 저장</span>
          </button>

          <button
            type="button"
            onClick={handleCopyJson}
            data-testid="export-json-copy-btn"
            className="min-h-[44px] px-3 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white flex items-center justify-center gap-1.5 transition"
          >
            {copiedBackup ? (
              <Check className="w-4 h-4 text-[#46D369]" />
            ) : (
              <Copy className="w-4 h-4 text-[#F5C518]" />
            )}
            <span>{copiedBackup ? '복사됨' : 'JSON 복사'}</span>
          </button>
        </div>

        <div className="space-y-2 pt-1 border-t border-white/10">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white flex items-center justify-center gap-1.5 transition"
          >
            <Upload className="w-4 h-4" />
            <span>백업 JSON 파일 불러오기</span>
          </button>

          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={3}
            placeholder="또는 백업 JSON 문자열을 여기에 붙여넣으세요..."
            data-testid="import-json-textarea"
            className="w-full p-2.5 rounded-xl bg-[#141414] border border-white/15 text-[12px] text-white placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#E50914]"
          />

          {importText.trim() && (
            <button
              type="button"
              onClick={() => handleApplyImport(importText)}
              data-testid="import-json-apply-btn"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold transition"
            >
              붙여넣은 JSON으로 복원 적용
            </button>
          )}

          {feedback && (
            <p
              data-testid="import-export-feedback"
              className={`text-[12px] font-semibold p-2.5 rounded-lg border ${
                feedback.type === 'ok'
                  ? 'bg-[#46D369]/12 border-[#46D369]/35 text-[#46D369]'
                  : 'bg-[#E50914]/15 border-[#E50914]/45 text-[#F87171]'
              }`}
            >
              {feedback.message}
            </p>
          )}
        </div>

        <div className="pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => setShowResetModal(true)}
            data-testid="open-reset-modal-btn"
            className="w-full min-h-[44px] px-3 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 hover:bg-[#E50914]/25 text-[#F87171] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Trash2 className="w-4 h-4" />
            <span>시청·찜 기록 전체 초기화</span>
          </button>
        </div>
      </section>

      {/* Reset Confirmation Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="시청 기록 초기화 확인"
          data-testid="reset-confirm-modal"
        >
          <div className="w-full max-w-[360px] bg-[#181818] rounded-2xl border border-white/15 p-4 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#E50914] shrink-0 mt-0.5" />
              <div>
                <h4 className="text-[15px] font-extrabold text-white">
                  시청 기록을 초기화할까요?
                </h4>
                <p className="text-[12px] text-[#B3B3B3] mt-1 leading-relaxed">
                  완료 표시한 회차({overall.watchedCount}화), 진행 중 기록, 찜한 에피소드(
                  {overall.bookmarkedCount}화)가 모두 삭제되며 되돌릴 수 없습니다.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                data-testid="reset-cancel-btn"
                className="min-h-[44px] rounded-xl bg-[#232323] border border-white/15 text-[13px] font-semibold text-white"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetWatchState();
                  setShowResetModal(false);
                  setFeedback({ type: 'ok', message: '모든 시청 및 찜 기록을 초기화했습니다.' });
                }}
                data-testid="reset-confirm-btn"
                className="min-h-[44px] rounded-xl bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-bold"
              >
                전체 초기화
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
