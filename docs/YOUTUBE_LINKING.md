# 모바일 YouTube 딥링크 & 재생 큐 아키텍처 (`YOUTUBE_LINKING.md`)

- **대상 모듈**: `web/src/lib/youtubeLinker.ts`, `web/src/components/YouTubeGuideModal.tsx`, `web/src/components/DetailDrawer.tsx`, `web/src/components/QuickLaunchCard.tsx`, `pipeline/match_and_dedup.py`
- **문서 목적**: 사용자가 스마트폰(iOS Safari / Android Chrome)에서 특집, 단일 회차, 안 본 화 큐, 찜한 화 큐를 탭했을 때 YouTube 앱(또는 폴백 브라우저)에서 원본 순서대로 재생되도록 보장하는 3단계 딥링크 전략, URL 모드 안전 규칙, 역순 재생목록 대안, 배치 상태 영속화를 정의합니다.

---

## 1. 실측 확인된 `watch_videos` 동작과 모바일 제약

### 1.1 `watch_videos` 엔드포인트 실측
- URL 형식: `https://www.youtube.com/watch_videos?video_ids={id1},{id2},...,{id50}`
- 서버 응답: 로그인이나 YouTube Data API OAuth 없이도 HTTP `303 See Other`로 응답하며 `https://www.youtube.com/watch?v={id1}&list=TLGG...` 형태의 **임시 익명 큐 재생목록(`TLGG...`)** 으로 리다이렉트합니다.
- 최대 한도: 1회 요청당 최대 **50개** `video_id`를 허용합니다.

### 1.2 iOS vs Android 모바일 실사용 제약 및 `android_intent` 패스스루 규칙
| 환경 | `watch?v=...` / `playlist?list=PL...` | `watch_videos?video_ids=...` (`TLGG...` 임시 큐) |
| :--- | :--- | :--- |
| **Android Chrome + YouTube 앱** | 표준 HTTPS App Links로 열리거나 `android_intent` 모드에서 `intent://...#Intent;package=com.google.android.youtube;scheme=https;end`로 앱 강제 실행 | **`android_intent` 모드에서도 반드시 표준 `https://www.youtube.com/watch_videos?...` 유지**. `/watch_videos`는 웹 HTTP 303 리다이렉트를 거쳐야 `TLGG...` 큐가 생성되므로 `intent://`로 감싸면 깨질 수 있음 |
| **iOS Safari + YouTube 앱** | Universal Links로 YouTube 앱이 열리며 네이티브 재생목록 큐를 100% 유지 | **주의**: iOS Universal Links가 `/watch_videos` 리다이렉트 전 URL을 가로챌 경우 YouTube 앱이 임시 `TLGG...` 세션을 넘겨받지 못하고 **첫 번째 영상만 단독 재생**할 수 있음 (Level 3 파트별 런처로 보완) |

- **`applyYouTubeUrlMode(httpsUrl, urlMode)` 구현 규약 (`youtubeLinker.ts`)**:
  - `urlMode === 'android_intent'`일 때 URL 경로를 파싱해 **`/watch?v=`** 와 **`/playlist?list=`** 만 `intent://...#Intent;package=com.google.android.youtube;scheme=https;end`로 변환합니다.
  - **`/watch_videos?video_ids=...`** 는 `urlMode === 'android_intent'`여도 변환하지 않고 원본 `https://www.youtube.com/watch_videos?...` 문자열을 그대로 반환합니다.

---

## 2. 재생목록 ID 엄격 분리 및 역순(`is_reverse_order`) 대응

### 2.1 `episode_playlist_id` vs `special_playlist_id`
- **`episode_playlist_id`** (단일 회차 전용 `PL...`, 현재 **32화** 적용):
  - 예: `MBCentertainment`의 `Infinite Challenge 20101106` (`PLF93B1A63B39DA186`).
  - 단일 회차를 누르면 이 재생목록만 열려 해당 회차가 끝나고 다른 날짜 회차로 엉뚱하게 점프하지 않습니다.
- **`special_playlist_id`** (다회차 특집 전용 `PL...`, **95개** 특집 연결 / **311화**에 할당):
  - 예: `PD 특공대` (`PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX`).
  - **"이 특집 전체 보기"** 버튼을 눌렀을 때만 사용하며, 단일 회차 기본 재생(`buildEpisodeLinkPlan`)에는 절대 사용하지 않습니다.
  - 상세 바텀시트(`DetailDrawer`)에서 사용자가 명시적으로 `"특집 목록에서 이 화부터 이어보기"`를 선택한 경우에만 `parts[0].special_playlist_index`가 유효할 때 `watch?v={video_id}&list={special_playlist_id}&index={special_playlist_index}`를 제공합니다.

### 2.2 역순 재생목록(`PlaylistEntry.is_reverse_order`) 감지 및 방영순 폴백
- **파이프라인 감지 (`match_and_dedup.py`)**: `_compute_is_reverse_order()`가 재생목록 내 영상들의 `(global_number, part_index)` 쌍을 비교해 내림차순 전이가 오름차순보다 많으면 `is_reverse_order: true`로 기록합니다.
  - 현재 `playlists.json` 전체 **230개** 목록 중 **4건**이 `is_reverse_order: true`이며, 이 중 특집 대표 `playlist_id`에 연결된 목록은 **2건**입니다(`sp-s01-reckless-challenge` `PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ`, `sp-myungsoo-12-2011` `PLmoHGB_WydFGitnvrpVSVjm3vfoA8IuJd`).
- **UI 대응 (`DetailDrawer.tsx`)**: 소속 특집의 재생목록이 `is_reverse_order: true`이면 `"이 공식 재생목록은 최신 화부터 역순 정렬되어 있습니다"` 안내 배너(`detail-reverse-order-warning`)를 표시하고, `buildEpisodeQueuePlan(..., { labelPrefix: '방영순 특집 큐' })`로 생성한 **방영순(정주행) `watch_videos` 큐 버튼**을 함께 제공합니다.

---

## 3. 3단계 모바일 YouTube 실행 계층 (`youtubeLinker.ts`)

### Level 1 — 검증된 네이티브 `PL...` 재생목록 딥링크 (최우선)
- **조건**:
  - 단일 회차에 `episode_playlist_id`가 존재할 때 (`segmented_only`):
    - 전체 회차 재생: `https://www.youtube.com/playlist?list={episode_playlist_id}`
    - 특정 파트 시작: `https://www.youtube.com/watch?v={video_id}&list={episode_playlist_id}&index={part_index}`
  - 특집 전체 보기에서 `special.playlist_id`가 존재하고 시청 필터(`excludeWatchedIds`, `skipPartKeys`)가 없을 때:
    - `https://www.youtube.com/playlist?list={special.playlist_id}`
- **장점**: iOS/Android 모두 YouTube 앱에서 네이티브 큐가 100% 보장됩니다.

### Level 2 — 동적 큐 딥링크 (`watch_videos`), 50편 초과 배치 시트 & 큐 서명 영속화
- **적용 대상**:
  - `올끌` / `옛드` 등 복수 파트로 구성된 단일 회차 (회차 전용 `PL`이 없는 경우)
  - **"찜한 에피소드(최애) 큐"**, **"안 본 화 큐"**, **"취향 추천 큐"**, **"방영순 특집 큐"**
  - `QuickLaunchCard`의 `"안 본 화 큐"` 및 `TastePicker` 추천 큐는 `skipPartKeys = getWatchedPartKeySet(watchState)`를 전달해 `in_progress` 회차의 이미 본 파트를 자동으로 건너뜁니다.
- **50편 초과 자동 청크 분할 (Batch Queue Sheet)**:
  - 큐에 모인 `video_id`가 50개를 초과하면 50개 단위로 자동 분할합니다(`MAX_WATCH_VIDEOS_BATCH = 50`).
  - `YouTubeGuideModal` 내 배치 시트에서 `"큐 1 · 1~24화 (50편)"`처럼 실제 회차 범위와 영상 수가 드러나는 카드로 렌더링합니다.
- **큐 서명(`computeQueueSignature`) 스코프별 영속화 (`YouTubeGuideModal.tsx`)**:
  - 배치 실행 완료 체크 상태(`checkedBatches`)는 전역 인덱스가 아니라 `exportBundle.videoIds`의 FNV-1a 해시(`q_{len}_{hash}`) 또는 `pl_{playlistId}` 키로 `localStorage` 키 **`mudo_archive_batches_v1`** (최대 50개 큐 서명 LRU 유지)에 저장합니다.
  - 따라서 모달을 닫았다 다시 열어도 동일 큐의 체크 상태는 유지되며, 서로 다른 큐(예: `"안 본 화 큐"` vs `"탐색 결과 큐"`) 간에 배치 1 체크 상태가 섞이지 않습니다.

### Level 3 — 인앱 순차 파트 런처 & 원클릭 ID/URL 내보내기 (iOS 안전망)
- **목적**: iOS에서 `watch_videos` 임시 큐(`TLGG`)가 첫 영상만 재생하더라도 사용자가 끊김 없이 다음 파트를 이어볼 수 있게 합니다.
- **UI 동작 (`DetailDrawer.tsx`)**:
  - `1편`, `2편`, `3편` 각 파트의 16:9 썸네일(`mqdefault.jpg` → `hqdefault.jpg` → 플레이스홀더), 직접 링크(`https://www.youtube.com/watch?v={video_id}`), `[완료 체크]` 버튼을 나란히 배치합니다.
  - 파트 시청 체크를 모두 완료하면 해당 회차가 자동으로 `watched`로 롤업됩니다(`watchStore.ts`).
- **원클릭 ID / URL 내보내기 (`YouTubeGuideModal.tsx`)**:
  - **Video ID 줄바꿈 목록**, **YouTube URL 목록**, **`watch_videos` 배치 URL 목록** 원클릭 클립보드 복사를 제공합니다.

---

## 4. 가용성 상태별 UI 실행 동작 요약 (실측 616화 기준)

| `availability_status` | 회차 수 | 배지 색 | 기본 1탭 실행 동작 및 필터 포함 여부 |
| :--- | :---: | :--- | :--- |
| `full_available` | **424화** | `#157347` (원본 완편) | 파트가 1개면 `watch?v=...`, 2개 이상이면 Level 2 `watch_videos` 큐 실행. **`"원본 완편만"` 필터 포함** |
| `segmented_only` | **32화** | `#1D4ED8` (분할 재생목록) | Level 1 `episode_playlist_id` 네이티브 `playlist?list=PL...` 실행. **`"원본 완편만"` 필터 포함** (`isOriginalFullStatus`로 424+32=456화 포함) |
| `partial_available` | **111화** | `#B45309` (부분 업로드) | 존재하는 원본 파트만 실행하며 누락 파트가 있음을 솔직히 안내. `"원본 완편만"` 필터 제외 |
| `unavailable_on_youtube` | **49화** | `#6B7280` (YouTube 미업로드) | 가짜 링크 생성 금지. 비활성 버튼 + 아카이브 플레이스홀더 썸네일 + 미등록 안내 |
