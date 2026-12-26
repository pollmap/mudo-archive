# 무한도전 아카이브 시스템 아키텍처 (`ARCHITECTURE.md`)

- **대상 프로젝트**: `mudo-archive` (무한도전 전 회차 아카이브 · 온톨로지 · 모바일 YouTube 딥링크 런처)
- **대상 범위**: 2005년 4월 23일 《무모한 도전》 1회부터 2018년 3월 31일 《무한도전》 본편 563회까지 시리즈 통산 **616부작** 전수
- **문서 목적**: 데이터 수집·정규화·중복 제거 파이프라인(`pipeline/`)과 모바일 퍼스트 정적 PWA(`web/`)의 종단간 구조, 확장 스키마, 실측 수치, 핵심 불변식(Invariants)을 정의합니다.

---

## 1. 시스템 설계 원칙

1. **전 회차 완전성 (616부작 0누락)**: 인기 특집 일부가 아니라 《무모한 도전》(27화) → 《무리한 도전》(6화) → 《퀴즈의 달인》(20화) → 《무한도전》 본편(563화)까지 총 **616화** 전부를 단일 정본 스키마로 관리합니다.
2. **원본 그대로 시청 원칙 (편집본 분리)**: `오분순삭`, `몰아보기`, `모음.zip`, `모아모아`, `요약본`, `[HOT]`, `[무도 special]` 등 재편집 클립은 정본 재생 슬롯에서 배제합니다. 공식 MBC 채널 3곳(**올끌**, **MBCentertainment**, **옛드**)의 원본 분할 업로드, 회차 세그먼트 재생목록, 정규 `N회` 에피소드만 정본 슬롯에 배치합니다.
3. **솔직한 가용성 표기**: YouTube 공식 채널에 미업로드되었거나 일부 파트만 남은 회차는 가짜 ID를 만들지 않고 `unavailable_on_youtube`(**49화**) 또는 `partial_available`(**111화**)로 명확히 표기합니다.
4. **카탈로그 1:1 정합성**: `youtube_catalog.json`의 `matched_episode_id`가 비어 있지 않은 모든 영상은 반드시 해당 에피소드의 `youtube.parts`에 포함되어야 하며(고아 매칭 **0건**, 현재 **1,623개** 파트 1:1 일치), 중복 제거·제외된 영상은 `matched_episode_id: null`과 명시적 `excluded_reason`을 기록합니다.
5. **모바일 우선 정적 아키텍처**: 별도 백엔드 서버나 OAuth 로그인 없이 `data/*.json` 정적 데이터셋과 브라우저 `localStorage`(`mudo_archive_watch_v1`, `mudo_archive_batches_v1`)만으로 동작합니다.

---

## 2. 종단간 데이터 흐름 (End-to-End Pipeline)

```text
[1단계: 정본 뼈대 수집 — fetch_episodes.py]
  ├─ English Wikipedia API (List_of_Infinite_Challenge_episodes, 15개 테이블, rowspan/colspan 전개)
  └─ TVMaze API (616개 엔트리: S1=27, S2=6, S3=20, S4=563)
        │  global_number(1..616) 및 실제 방영일 교차 검증
        ▼
  list[RawEpisode] (616건)

[2단계: 한국어화 · 온톨로지 · 특집 그룹핑 — enrich_ontology.py + korean_catalog_data.py]
  ├─ 한국어 정본 카탈로그(CURATED_KO): 전 616화 제목·시놉시스 100% 제공 (ko_source_counts.curated_ko = 616)
  │    (미큐레이션 회차 발생 시에만 youtube_official -> kowiki -> enwiki_localized 순으로 폴백)
  ├─ 방영일 기준 6개 시대(Era) 및 당시 실제 고정 멤버 매핑
  ├─ 6축 온톨로지 태그 부여 + 연속 시청 그래프(prev/next/sequel_ids/related_special_ids)
  └─ 특집 단위 그룹핑(Special[] 292건: 연작 149건 + 단편 143건)
        ▼
  (list[Episode], list[Special])

[3단계: YouTube 크롤링 · 필터링 · 중복제거 — crawl_youtube.py + match_and_dedup.py]
  ├─ 올끌(UChY4PXxJI0aJYsGT1X6INWA) 전체 업로드 + 무도 재생목록
  ├─ MBCentertainment(UCiBr0bK06imaMbLc8sAEz0A) 연도별 재생목록 검색(2006..2018) 및 세그먼트 목록
  ├─ 옛드(UCG5bAssl2H0wjLG4BEv5ScQ) 검색(무한도전/무모한 도전/무리한 도전/퀴즈의 달인) + 공식 목록
  ├─ 오분순삭(UC9idb-NIhZrI6wkPesc3MUg) 제외 블랙리스트 수집
  └─ 외부 큐레이션(@moohandojyun_luv 등) 목록의 항목별 공식·비편집 검증 및 역순(is_reverse_order) 판별
        │  LIVE/비공개/쇼츠(<90s)/타 방송/편집본 차단, 제목 검증 날짜 매칭, 1:1 카탈로그 동기화, 썸네일 생성
        ▼
  YouTubeCatalogItem[] (4,953건), PlaylistEntry[] (230건), EpisodeYouTubeInfo, Special 썸네일/집계

[4단계: 정본 산출물 빌드 & 무결성 검증 — build_catalog.py]
  └─ data/{eras,ontology,specials,episodes,youtube_catalog,playlists,coverage_report}.json
        │  Pydantic v2 불변식 검증 + web/public/data/*.json 바이트 단위 동기화
        ▼
[5단계: 모바일 PWA 런타임 — web/]
  └─ vite.config.ts가 ../data/*.json -> web/public/data/*.json 동기화
     ├─ dataLoader.ts (O(1) 인덱스 맵)
     ├─ tasteEngine.ts (5단계 취향 스코어링 + 단편 에피소드 독립 평가 + skipPartKeys)
     ├─ youtubeLinker.ts (3단계 모바일 YouTube 딥링크 + /watch_videos HTTPS 유지 + 50편 배치)
     ├─ ThumbnailImage.tsx (mqdefault -> hqdefault -> 아카이브 SVG/CSS 플레이스홀더, 0/1/2/3/4+ 콜라주)
     └─ watchStore.ts (파트->회차 롤업, 찜 큐, JSON 백업/복원)
```

---

## 3. 정본 616화 병합 및 방영일·제목 검증 규칙

1. **Wikipedia 15개 테이블 파싱 (`fetch_episodes.py`)**:
   - Table 1(S1 무모한 도전 27화), Table 2(S2 무리한 도전 6화 + 퀴즈의 달인 20화 = 26화), Table 3~15(S3 무한도전 본편 2006~2018년 563화).
   - 2016년 테이블처럼 위키 마크업 클래스가 `wikitable`이 아닌 `wiki table`로 작성된 경우도 헤더 텍스트(`No. overall` 또는 `Season 3 (`) 기준으로 누락 없이 포착합니다.
   - 같은 방영일에 여러 코너가 방송된 회차는 HTML 그리드 전개 알고리즘으로 `rowspan`/`colspan`을 복제 전개해 동일 `global_number`의 모든 세그먼트 시놉시스와 게스트 정보를 보존합니다.
2. **TVMaze 616건과 1:1 매핑**:
   - `TVMaze S1(27)` ↔ `Wiki S1(27)`, `TVMaze S2(6)+S3(20)=26` ↔ `Wiki S2(26)`, `TVMaze S4(563)` ↔ `Wiki S3(563)`.
   - 연도별 휴방·결방 보정: Wikipedia 표에 공란이 있거나 결방 전 주 날짜가 잘못 기재된 일부 회차(예: 2007년 신년특집 `2007-01-06`, 2009년 5월 결방 순연 회차 E155~E157, 2012년 파업 온라인 특별편 E287 `2012-07-21`)는 실제 MBC 토요일 방영일인 TVMaze `airdate`를 우선 적용합니다.
3. **제목 검증 날짜 매칭 및 동시 방영 코너 보호 (`match_and_dedup.py`)**:
   - `air_date`가 일치하더라도 영상 제목에 인용된 코너명(`_extract_quoted_segments`)이 해당 회차·특집과 유사도 `< 0.2`이면서 다른 날짜 회차와 강하게(`>= 0.65`) 일치하면 오기입 충돌(`date_title_mismatch`)로 차단합니다(예: `2012-10-27` 날짜 오기로 `300회 특집 - 쉼표 (2)`에 잘못 붙던 `어떤 가요` 영상 차단). `[N月의 무도]` 월 표기와 단일 대상이 명확한 경우에만 교정 재할당합니다.
   - 같은 날 두 코너가 정상 방송된 회차(`CO_BROADCAST_CORNERS_BY_EP`: `ic-s03-e002` `캔디`, `e020/e021` `초등학교에 가다`, `e298` `행쇼`, `e301` `해님달님` 등)는 보호합니다.
   - 동일 `part_index` 슬롯 경합 시 `_select_channel_parts()`는 길이(`duration_sec`)보다 **회차·특집 제목 유사도**를 최우선으로 승자를 정하고, 정당한 동시 방영 별도 코너는 비어 있는 보조 파트 슬롯으로 보존합니다.
   - `[N月의 무도]` 월별 영상은 `_split_monthly_quote_and_ep_hint()`로 따옴표 안팎의 편수·회차 힌트와 별칭(`alias_map`)을 해석해 월 경계를 넘는 다부작 특집(`여드름 브레이크`, `인도` 등)까지 구제합니다.

---

## 4. 채널 계층, 편집본 분리 및 실측 커버리지 (`coverage_report.json`)

### 4.1 공식 채널 우선순위 및 정본 분류

| 계층 | 채널 소스 | 조건 및 처리 원칙 |
| :--- | :--- | :--- |
| **Tier 1 (`original_full_part` / `original_single_full`)** | 올끌 (`UChY4PXxJI0aJYsGT1X6INWA`) | 회차별 `1편`, `2편` 또는 단일 본편 풀버전. 합산 `duration >= 1,800s`(또는 매칭 파트 2개 이상 합산 `>= 1,500s`)이면 `full_available`, `>= 300s` 단일/소수 파트만 있으면 `partial_available`. |
| **Tier 2 (`original_segmented_playlist`)** | MBCentertainment (`UCiBr0bK06imaMbLc8sAEz0A`) | `올끌`이 `full_available`을 채우지 못한 회차에 대해 `MBC_SEGMENTED_PL_RE`(`Infinite Challenge ... YYYYMMDD(&MMDD)`) 및 `Season N` 세그먼트 재생목록(`>= 3`편, 합산 `>= 1,800s`)을 `segmented_only` + `episode_playlist_id`로 채택. |
| **Tier 1.5 (`original_full_part` / `original_single_full`)** | 옛드 (`UCG5bAssl2H0wjLG4BEv5ScQ`) | `올끌` 완편 및 `MBCentertainment` 세그먼트 목록이 없는 회차에서 `무모한 도전 N회`, `무리한 도전 N회`, `퀴즈의 달인 N회`, `무한도전 N회` 영상을 시즌/회차 교차 검증으로 연결. |
| **Tier 3 (`edited_highlight` / `edited_compilation`)** | 오분순삭 (`UC9idb-NIhZrI6wkPesc3MUg`) 및 편집·모음본 | `오분순삭`, `몰아보기`, `모음.zip`, `요약본`, `존버당`, `asmr`, `무도학개론`, `[HOT]`, `[레전드 SONG]`, `[무도 special]` 등은 정본 슬롯에서 **완전 배제**합니다. 단, `ORIGINAL_SPLIT_WITH_DATE_RE`(`N편` + `MBCYYMMDD방송` 동시 표기) 원본 분할 영상은 클릭베이트 수식어만으로 오배제하지 않습니다. |
| **재생목록 검증 및 항목 정제 (`playlists.json`)** | 외부 큐레이션(`@moohandojyun_luv`), 올끌, 옛드 목록 | `_is_official_non_edited_playlist()`가 목록 전체를 폐기하지 않고 **항목 단위로 정제**하여 `<90s` 쇼츠·비공개·편집본을 걸러낸 뒤 공식 비편집 영상 `>= 2`개 이상이면 채택합니다. 영상 순서가 방영순의 역순이면 `is_reverse_order: true`로 표시합니다. |

### 4.2 실측 커버리지 요약 (`data/coverage_report.json` 기준)

| 지표 항목 | 실측 수치 | 비고 |
| :--- | :---: | :--- |
| **전체 정본 에피소드 (`total_episodes`)** | **616** | `S1(27) + S2(26) + S3(563)` |
| **원본 완편 (`full_available`)** | **424** | `original_full_part` / `original_single_full` 기준 |
| **분할 재생목록 (`segmented_only`)** | **32** | `MBCentertainment` 회차 전용 `PL...` |
| **부분 업로드 (`partial_available`)** | **111** | 일부 파트 또는 짧은 원본 클립 보유 |
| **YouTube 미업로드 (`unavailable_on_youtube`)** | **49** | 가짜 링크 없이 메타 아카이브로 제공 |
| **정본 파트 총계 (`episodes[*].youtube.parts`)** | **1,623** | `youtube_catalog.json` 매칭과 1:1 일치 (고아 0건) |
| **스캔된 총 YouTube 항목 (`total_youtube_videos_scanned`)** | **8,080** | `pipeline/.cache/youtube/` 402개 캐시 기반 |
| **고유 카탈로그 영상 (`unique_catalog_videos`)** | **4,953** | 중복 제거 병합 후 고유 `video_id` |
| **슬롯/소스 중복 제거 (`dedup_removed_total`)** | **1,894** | 동일 파트/타 소스 대체분 정리 |
| **편집본 제외 (`excluded_edited_count`)** | **310** | 정본 슬롯 유입 `edited_highlight: 0`, `edited_compilation: 0` |
| **라이브·무효·쇼츠 제외 (`excluded_live_or_invalid_count`)** | **1,003** | `<90s` 쇼츠, 비공개/삭제, LIVE, 타 방송 |
| **특집 (`specials.json`) / 재생목록 (`playlists.json`)** | **292 / 230** | 연작 149건 + 단편 143건 / 역순 목록 4건 포함 |

---

## 5. 확장 스키마 및 썸네일·UI 설계 (`models.py`, `archive.ts`, `ThumbnailImage.tsx`)

### 5.1 확장 스키마 필드 (`pipeline/models.py` ↔ `web/src/types/archive.ts`)

기존 식별자(`ic-s{01|02|03}-e{NNN}`)와 공개 인터페이스를 유지하면서 썸네일과 역순 판별 필드를 추가했습니다.

- **`YouTubePart`**:
  - `thumbnail_url: str` — `https://i.ytimg.com/vi/{video_id}/mqdefault.jpg` (16:9 기본)
  - `hq_thumbnail_url: str` — `https://i.ytimg.com/vi/{video_id}/hqdefault.jpg` (2차 폴백)
- **`Episode`**:
  - `thumbnail_url: Optional[str]` — `youtube.parts[0].thumbnail_url` (미등록 49화는 `null`, 가용 567화는 URL 제공)
  - `hq_thumbnail_url: Optional[str]` — `youtube.parts[0].hq_thumbnail_url`
- **`Special`**:
  - `thumbnail_url: Optional[str]` — 대표 썸네일 (`mqdefault.jpg`, 총 279개 특집 보유)
  - `preview_thumbnails: list[str]` — 특집 내 서로 다른 회차(부족 시 파트)에서 추출한 최대 **4장**의 `mqdefault.jpg` 목록
  - `preview_hq_thumbnails: list[str]` — `preview_thumbnails`에 1:1 대응하는 `hqdefault.jpg` 목록
- **`YouTubeCatalogItem`**:
  - `thumbnail_url: str` — `https://i.ytimg.com/vi/{video_id}/mqdefault.jpg`
- **`PlaylistEntry`**:
  - `is_reverse_order: bool = False` — 재생목록 내 영상의 `(global_number, part_index)`가 방영순 대비 역순으로 정렬되어 있으면 `true`

### 5.2 UI 썸네일 컴포넌트 및 폴백 규약 (`ThumbnailImage.tsx`)

- **`ThumbnailImage`**: `aspect-video`, `loading="lazy"`, `decoding="async"`, `object-cover`를 기본으로 사용합니다.
  - **3단계 폴백 체인**: `mqdefault.jpg` 로드 시도 → `onError` 시 `hqdefault.jpg`로 전환 → 재차 `onError` 발생(또는 `thumbnailUrl`이 `null`) 시 `#1B2E59` / `#F6F5F0` 아카이브 배지·제목 SVG/CSS 플레이스홀더를 렌더링해 DOM에 깨진 `<img>`(`naturalWidth === 0`)가 남지 않도록 보장합니다.
- **`SpecialThumbnailCollage`**: `preview_thumbnails` 개수에 따라 `0`(아카이브 카드), `1`(단일 16:9), `2`(좌우 2분할 `grid-cols-2`), `3`(좌 1 + 우 2분할), `4+`(최대 4장 `2x2` 그리드) 레이아웃을 렌더링하며 각 타일마다 동일한 3단계 폴백을 적용합니다.
- **적용 화면**: `QuickLaunchCard`(오늘의 무도·이어보기), `EpisodeCard`, `OntologyExplorer`(특집 콜라주·회차 목록), `DetailDrawer`(상단 커버·개별 파트), `TastePicker`(추천 카드), `WatchProgressView`(찜·최근 기록) 등 앱 전체 6개 주요 화면에 일관되게 적용됩니다.

### 5.3 핵심 불변식 (Invariants)
- **ID 유일성**: `episode_id`는 `ic-s{01|02|03}-e{NNN}` 형식으로 616개 전부가 유일합니다.
- **재생목록 ID 엄격 분리**: `episode_playlist_id`는 단일 회차 전용 `PL...`, `special_playlist_id`는 다회차 특집 전용 `PL...`로 분리해 단편 재생 시 다른 회차로 넘어가는 현상을 막습니다.
- **한글 100% 보장**: 616화 전원의 `title_ko`와 `synopsis_ko`는 최소 1자 이상의 한글(`[가-힣]`)을 포함해야 합니다.
- **파트 순서 결정론**: 모든 `parts`는 `part_index` 오름차순으로 정렬되며 동일 `video_id` 중복을 금지합니다.
- **PWA 아이콘**: `web/public/icons/`에 PNG 자산(`icon-192.png`, `icon-512.png`, `apple-touch-icon-180.png`)과 SVG 자산을 함께 배치해 iOS Safari 및 Android Chrome 홈 화면 추가를 지원합니다.

---

## 6. 검증 체계

| 검증 계층 | 실행 명령 | 검증 대상 및 규모 |
| :--- | :--- | :--- |
| **파이프라인 · 데이터 무결성** | `python -X utf8 -m pytest pipeline/tests -v` | 5개 테스트 파일(`test_models`, `test_match_and_dedup`, `test_catalog_integrity`, `test_adversarial_regressions`, `test_spec_acceptance`), **31개 테스트** |
| **웹 단위 · 수용 기준 · 빌드** | `cd web; npm test -- --run; npm run build` | Vitest 5개 파일(`youtubeLinker`, `watchStore`, `tasteEngine`, `adversarialRegressions`, `specAcceptance`), **30개 테스트** + `tsc --noEmit` + Vite 프로덕션 빌드 |
| **모바일 실측 E2E** | `python -X utf8 web/e2e/mobile_e2e.py` | Playwright `390x844` · `320x568` 뷰포트에서 0 가로 오버플로우, 썸네일 `naturalWidth > 0`/플레이스홀더 무결성, `원본 완편만`(`full_available` + `segmented_only`), `android_intent` `/watch_videos` HTTPS 유지, 큐 서명별 체크 영속화, PWA PNG 아이콘 검증 |
