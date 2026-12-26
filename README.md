# 무한도전 아카이브 · 온톨로지 & 모바일 YouTube 런처

- **라이브 배포 (GitHub Pages)**: https://pollmap.github.io/mudo-archive/

《무한도전》(2005년 1기 《무모한 도전》 ~ 2018년 본편 563회 종영, 통산 **616화**) 전 회차의 한국어 설명·6축 온톨로지를 구축하고, MBC 공식 YouTube 채널(`올끌`, `MBCentertainment`, `옛드`)의 **원본 업로드 및 세그먼트 재생목록**을 중복 제거 매칭하여 모바일에서 원탭으로 YouTube 앱을 실행하는 정적 웹/PWA 아카이브입니다.

- **원본 그대로 시청 원칙**: `오분순삭`, `몰아보기`, `모음.zip`, `LIVE` 스트리밍, `<90초` 쇼츠는 정본 재생 슬롯에서 제외하고, 공식 원본 파트(`1편`, `2편`, ...), 회차별 세그먼트 재생목록, `옛드` 정규 회차(`N회`)만 연결합니다.
- **실측 기반 가용성 표기** (`data/coverage_report.json` 기준, 총 **616화**):
  - `full_available` (원본 완편): **424화** (`original_full_part` / `original_single_full`)
  - `segmented_only` (분할 재생목록): **32화** (`original_segmented_playlist`, 회차 전용 `PL...`)
  - `partial_available` (부분 업로드): **111화**
  - `unavailable_on_youtube` (YouTube 미업로드): **49화**
- **모바일 3단계 YouTube 연결 및 썸네일**:
  1. `Level 1`: 단일 회차(`episode_playlist_id`) 및 특집(`special_playlist_id`) 공식 `PL...` 재생목록 네이티브 앱 실행 (역순 재생목록 감지 시 방영순 `watch_videos` 큐 대안 제공)
  2. `Level 2`: `watch_videos?video_ids=...` 동적 큐 및 **50편 초과 배치 큐 시트** (큐 서명별 `mudo_archive_batches_v1` 체크 영속화)
  3. `Level 3`: 파트별 개별 실행 + 시청 체크(회차 자동 완료 롤업) + Video ID/URL 목록 원클릭 복사
  4. **썸네일 3단계 폴백**: `mqdefault.jpg` → `hqdefault.jpg` → 아카이브 카드 플레이스홀더(`ThumbnailImage` · `SpecialThumbnailCollage`)

---

## 저장소 구조

```text
mudo-archive/
├── docs/                  # 아키텍처, 6축 온톨로지, 모바일 YouTube 딥링크 설계 문서
├── pipeline/              # Python 수집·한국어화·yt-dlp 크롤링·중복제거·카탈로그 생성
│   ├── .cache/youtube/    # 증분 yt-dlp 플랫 JSON 캐시 (402개 파일)
│   └── tests/             # 스키마, 중복제거, 수용 기준, 무결성 pytest 스위트 (5개 파일, 31개 테스트)
├── data/                  # 생성된 정본 JSON 7종 (총 616화, 292개 특집, 230개 재생목록, 4,953개 카탈로그 영상)
└── web/                   # Vite + React + TypeScript + Tailwind 모바일 퍼스트 웹/PWA
    ├── e2e/mobile_e2e.py  # Playwright 390x844 & 320x568 모바일 뷰포트 실측 E2E 검증
    ├── public/icons/      # PWA PNG(192/512/180 apple-touch-icon) 및 SVG 아이콘
    └── src/               # 코어 엔진(lib/), UI 컴포넌트(components/), Vitest 단위·수용 테스트 (5개 파일, 30개 테스트)
```

---

## 1. Python 데이터 파이프라인 실행

Windows 환경에서는 한글 인코딩 깨짐 방지를 위해 `-X utf8` 옵션을 함께 사용합니다.

```powershell
cd mudo-archive
pip install -r pipeline\requirements.txt

# 전체 크롤링 + 616화 병합 + 온톨로지 + 중복제거 매칭 실행
python -X utf8 pipeline\run_pipeline.py

# 기존 크롤링 캐시를 사용해 매칭·JSON 빌드만 재실행
python -X utf8 pipeline\run_pipeline.py --skip-crawl

# 크롤링 단계만 실행해 pipeline/.cache/youtube 캐시 갱신
python -X utf8 pipeline\run_pipeline.py --crawl-only

# 생성된 data/*.json 무결성 검증만 수행
python -X utf8 pipeline\run_pipeline.py --validate-only
```

---

## 2. 핸드폰(LAN)에서 바로 접속해 사용하기

프런트엔드(`web/vite.config.ts`)는 기동 및 빌드 시 `../data/*.json`을 `web/public/data/*.json`으로 자동 동기화합니다.

### 개발 서버로 핸드폰 테스트
```powershell
cd mudo-archive\web
npm install
npm run dev -- --host
```

### 프로덕션 빌드 후 프리뷰 서버로 핸드폰 사용 (권장)
```powershell
cd mudo-archive\web
npm run build
npm run preview -- --host
```

1. PC와 스마트폰을 **같은 Wi-Fi**에 연결합니다.
2. 터미널에 출력된 `Network: http://192.168.x.x:4173/` 주소로 스마트폰 브라우저(iOS Safari / Android Chrome)에서 접속합니다.
3. 브라우저 메뉴에서 **홈 화면에 추가**를 선택하면 PNG 아이콘(`192x192`, `512x512`, `180x180` Apple Touch Icon)이 적용된 PWA 앱처럼 사용할 수 있습니다.
4. Android Chrome에서 개별 영상이나 재생목록 링크가 브라우저 탭으로 열릴 경우 상단 `YT 연결` 설정에서 **Android Intent 강제** 모드로 전환할 수 있습니다. (단, `/watch_videos` 연속 큐는 HTTP 303 `TLGG...` 리다이렉트 보존을 위해 항상 표준 HTTPS를 유지합니다.)

---

## 3. 정적 호스팅 배포

`web/vite.config.ts`는 상대 경로(`base: './'`)로 설정되어 있어 서버 없이 정적 호스팅으로 배포할 수 있습니다.

```powershell
cd mudo-archive\web
npm run build
```

생성된 `web/dist` 디렉터리를 **GitHub Pages**(저장소 내 `.github/workflows/deploy-pages.yml` 자동 배포 설정 포함), **Vercel**, **Cloudflare Pages**, **Netlify** 등에 그대로 배포할 수 있습니다.

> 시청 이력·찜 목록은 브라우저 `localStorage`(`mudo_archive_watch_v1`), 배치 큐 완료 체크는 큐 서명 단위로 `mudo_archive_batches_v1`에 저장되며, **내 기록** 탭에서 JSON 파일 내보내기·가져오기로 백업 및 기기 이전이 가능합니다.

---

## 4. 테스트 및 검증 명령

```powershell
# 1. Python 파이프라인 단위·회귀·수용 테스트 및 data/*.json 무결성 검증 (5개 파일, 31 passed)
cd mudo-archive
python -X utf8 -m pytest pipeline/tests -v

# 2. 프런트엔드 단위·수용 테스트 (Vitest 5개 파일, 30 passed) 및 타입·빌드 검증
cd mudo-archive\web
npm test -- --run
npm run build

# 3. 모바일 뷰포트(390x844 & 320x568) 실측 E2E 검증 (Playwright)
cd mudo-archive
python -X utf8 web/e2e/mobile_e2e.py
```

- 자세한 파이프라인·스키마 구조는 `docs/ARCHITECTURE.md`, 6축 온톨로지·특집 그룹핑·추천 모델은 `docs/ONTOLOGY.md`, 모바일 YouTube 딥링크와 배치 큐 설계는 `docs/YOUTUBE_LINKING.md`를 참고해 주십시오.
