# 무한도전 6축 온톨로지 · 특집 그룹핑 · 취향 추천 모델 (`ONTOLOGY.md`)

- **대상 파일**: `pipeline/models.py`, `pipeline/korean_catalog_data.py`, `pipeline/enrich_ontology.py`, `data/ontology.json`, `data/eras.json`, `data/specials.json`, `web/src/lib/tasteEngine.ts`, `web/src/components/OntologyExplorer.tsx`
- **문서 목적**: 616화 전 회차를 다차원 구조로 탐색·추천하기 위한 6개 시대 매핑, 6축 온톨로지 분류 체계, `ko_source` 정직성 원칙, 특집 병합·분할 규칙, 그리고 5단계 취향 고르기 스코어링 모델을 명세합니다.

---

## 1. 6개 시대(Era) 구분 (`data/eras.json`)

| `era_id` | 명칭 | 방영 기간 | 회차 범위 | 화수 | 시대 성격 및 고정 출연진 기준 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `era-1-reckless` | 무모한 도전 (1기) | 2005-04-23 ~ 2005-10-22 | 통산 1~27화 | 27화 | 토요일 코너 편성. 인간 vs 사물·자연 대결. 유재석, 정형돈, 노홍철 중심(초기 이켠·박명수·하하 등 게스트 합류). |
| `era-2-unreasonable` | 무리한 도전 & 퀴즈의 달인 (2기) | 2005-10-29 ~ 2006-04-29 | 통산 28~53화 | 26화 | 무리한 도전(6화) → 퀴즈의 달인(20화). 박명수·정준하·하하가 순차 합류하며 6인 체제 원형 형성. |
| `era-3-early-classic` | 무한도전 초기·전성기 도약 | 2006-05-06 ~ 2008-05-31 | 본편 1~107회 | 107화 | 독립 프로그램 승격. 유재석·박명수·정준하·정형돈·노홍철·하하 6인 체제 정착, 가요제·무한뉴스·대결 포맷 정립. |
| `era-4-golden-6` | 6~7인 황금기 | 2008-06-07 ~ 2012-07-21 | 본편 108~287회 | 180화 | 전진(08~09), 길(09~) 합류 및 하하 복귀(10~). 추격전(돈 가방을 갖고 튀어라, 여드름 브레이크), 무한상사, 장기 프로젝트(봅슬레이·레슬링·조정), 가요제 전성기. |
| `era-5-10th-anniv` | 10주년·대형 프로젝트기 | 2012-07-28 ~ 2015-12-31 | 본편 288~460회 | 173화 | 선택 2014, 토토가, 식스맨(광희 합류), 배달의 무도, 무도 공개수배 등 대형 사회·문화 프로젝트 및 10주년 기획. |
| `era-6-late-finale` | 후기·변화 및 시즌1 종영 | 2016-01-02 ~ 2018-03-31 | 본편 461~563회 | 103화 | 양세형·조세호 합류. 릴레이툰, 무한상사 액션(위기의 회사원), 토토가2·3(젝스키스·H.O.T.), 히스토리×힙합, 시즌1 종영. |

- `build_eras()`는 6개 시대의 `episode_count` 합이 정확히 **616**이 되도록 설계합니다 (`27 + 26 + 107 + 180 + 173 + 103 = 616`).
- 각 회차의 `cast_members`는 정적 일괄 목록이 아니라 `get_cast_by_air_date()`로 **실제 방영일(`air_date`) 기준 활동 멤버**를 계산합니다(예: 하하 군 복무 공백기 `2008-02 ~ 2010-03`, 전진 `2008-06 ~ 2009-10`, 길 `2009-04 ~ 2014-04`, 광희 `2015-05 ~ 2017-03`, 양세형 `2016-04 ~`, 조세호 `2018-01 ~`).

---

## 2. 6축 온톨로지 택소노미 (`data/ontology.json`)

모든 `Episode`와 `Special`은 아래 6개 축(총 44개 태그)의 정규화된 태그 ID를 반드시 갖습니다.

### 축 1. `format` (장르 / 포맷, 9종, 1~3개)
| 태그 ID | 한국어 레이블 | 설명 및 대표 특집 |
| :--- | :--- | :--- |
| `chase` | 추격전·심리전 | 돈 가방을 갖고 튀어라, 꼬리잡기, 여드름 브레이크, 무도 공개수배, 빙고 추격전 |
| `music_festival` | 가요제·음악·공연 | 강변북로·올림픽대로·서해안·자유로·영동고속도로 가요제, 토토가 1·2·3, 나름 가수다, 쓸친소 |
| `sitcom_skit` | 무한상사·상황극·콩트 | 무한상사 야유회/뮤지컬/액션, 명수는 12살, 정총무가 쏜다, 소문난 칠공주 |
| `talk_studio` | 무한뉴스·토론·스튜디오 | 무한뉴스, 100분 토론, 못친소, 퀴즈의 달인, 예능총회 |
| `long_project` | 장기 프로젝트·스포츠 | 봅슬레이, 레슬링 WM7, 조정, F1, 에어로빅, 스피드 레이서 |
| `travel_variety` | 여행·해외·바캉스 | 뉴질랜드, 인도, 알래스카, 하와이, 오호츠크해, 방콕, LA, 자메이카 |
| `physical_challenge` | 초기 대결·극한 알바·몸개그 | 무모한 도전 전편, 무인도, 극한 알바, 정준하 100km 국수, 매운맛·혹한기 훈련 |
| `calendar_annual` | 달력·연말정산·명절 | 매년 달력 만들기, 연말정산 뒤끝공제, 설/추석 특집, 무한도전 어워즈 |
| `documentary_empathy` | 배달·역사·공익·감동 | 배달의 무도, 위대한 유산(역사×힙합), 태안 살리기, 한글 특집, 북극곰의 눈물 |

### 축 2. `themes` (소재 / 테마, 8종, 1~4개)
- `betrayal_mindgame` (배신·두뇌싸움)
- `teamwork_crisis` (협동·위기탈출)
- `nostalgia_retro` (레트로·90년대·토토가)
- `parody_movie` (영화·드라마 패러디)
- `food_mukbang` (먹방·요리)
- `audience_together` (시청자·특집 참여)
- `character_chemistry` (관계성·하와수·형돈GD 등)
- `history_culture` (역사·한글·해외동포)

### 축 3. `members_focus` (핵심 멤버 / 조합, 14종, 1~4개)
- 개인 멤버(11): `yoo_jaeseok`, `park_myungsoo`, `jeong_junha`, `jeong_hyungdon`, `no_hongchul`, `haha`, `gil`, `junjin`, `hwang_kwanghee`, `yang_sehyung`, `jo_seho`
- 조합/단체(3): `hawasu` (하와수: 박명수·정준하), `nomad_chul` (찌롱이·사기꾼 라인: 노홍철·하하), `group_all` (단체 케미)
- **`gil` 인명 정밀 매칭 규칙 (`enrich_ontology.py`)**: 단순 부분 문자열(`"길" in text`) 검사는 `"친해지길"`, `"길거리"` 같은 일반 어휘를 오탐하므로 금지합니다. 반드시 **실제 출연진·게스트(`"길" in cast_members or "길" in guests`)** 조건과 **`GIL_PERSON_RE` 인명 경계 패턴**(`길메오`, `죄와 길`, 독립 어절 `길`)을 동시에 만족할 때만 `gil` 태그를 부여합니다. 현재 데이터에서는 길의 실제 활동·출연 회차 9화(`ic-s03-e193~e197`, `e234`, `e235`, `e237`, `e238`)에만 정확히 부여됩니다.

### 축 4. `mood` (분위기 / 시청 감성, 5종, 1~3개)
- `high_tension` (도파민·긴장감), `comfort_laugh` (편안한 웃음·밥친구), `chaotic_absurd` (병맛·대환장), `touching_warm` (감동·울컥), `nostalgic` (추억·레트로)

### 축 5. `viewing_context` (시청 상황 / 분량, 5종, 1~3개)
- `meal_companion` (밥친구 1편 단발), `binge_arc` (주말 몰아보기 2~6화 장편), `late_night_chill` (새벽·잔잔한 토크), `first_timer_pick` (입문자 추천), `deep_fan_cut` (골수팬 숨은 명작)

### 축 6. `intensity` (몰입도 / 집중 요구, 3종, 단일 값)
- `background_easy` (틀어두고 보기 좋음), `medium_engage` (가볍게 집중), `high_focus` (자막·추리 놓치면 안 되는 고몰입)

---

## 3. 한국어 메타데이터 정직성(`ko_source`) 및 정제 규칙

1. **`ko_source` 출처 정직성 (`data/coverage_report.json`)**:
   - `KoSource` 열거형은 `curated_ko`, `youtube_official`, `kowiki`, `enwiki_localized` 4종을 정의합니다.
   - `enrich_episodes()`는 실제로 제목과 시놉시스를 공급한 출처만을 기록합니다. 현재 616화 전원이 정본 한국어 카탈로그(`CURATED_S1_S2_SYNOPSES`, `CURATED_S3_SPECIALS`, `S3_EXACT_EPISODE_KO`)에 의해 작성되었으므로 **`curated_ko: 616`**, `youtube_official: 0`, `kowiki: 0`, `enwiki_localized: 0`으로 정직하게 집계됩니다.
   - 과거처럼 큐레이션 회차에 YouTube 한국어 제목이 존재한다는 이유만으로 `youtube_official`을 덮어쓰지 않으며, `youtube_official`·`kowiki`·`enwiki_localized`는 향후 미큐레이션 회차 폴백이 발생할 때만 사용됩니다.
2. **게스트·제목·사실관계 정제 (`korean_catalog_data.py`)**:
   - `parse_guests_to_ko()`는 위키백과 영문 서술형 문장·절(`_is_wikipedia_narrative_clause`, 3단어 이상 미매핑 영문 설명)을 차단해 게스트 목록 내 영문 서술문 **0건**을 유지하며, `GUEST_KO_MAP`을 통해 주요 출연진을 한국어로 현지화합니다(총 320화, 1,280개 게스트 항목).
   - 인물·제목 오기 수정: E475(`퍼펙트 센스 (2)`)의 `"블락비 지코"` 표기 정정, E321의 `"노 스트레스 특집"` 오탈자 제거 등을 정본 카탈로그에 반영했습니다.
3. **촬영지 보강 (`_infer_locations`)**:
   - 특집별 명시 촬영지와 회차 제목·시놉시스 키워드 기반 로케이션 매핑을 결합해 **428화**에 구체적 국내외 촬영지를 부여했습니다(나머지 **188화**는 방영 시기 기준 기본 스튜디오인 `여의도 MBC` 또는 `상암 MBC` 적용).

---

## 4. 특집(`Special`) 병합·분할 및 연속 시청 그래프 (`292개 특집`)

1. **특집 병합 및 과잉 묶음 분할 (`data/specials.json`)**:
   - 전체 **292개** 특집 중 **149건이 연작 특집(2화 이상)**, **143건이 단편 특집(1화)**입니다.
   - 기존에 1화씩 쪼개져 있던 연속 다부작 특집(여름방학 1~2, 신화 퀴즈 1~2, 납량특집 1~2, 효도르 1~2, 티에리 앙리 1~2, DIY 1~3, 2009 달력 1~2, 퀴즈의 제왕 1~2, 연애조작단 1~2, 짝꿍 1~2, 무도를 부탁해 1~2, 무도 투어 1~2, 무도리 GO 1~2, 너의 이름은 1~2, 대결 하나마나 1~2, LA 랜드 1~2, 무도의 밤 1~2, 1시간 전 1~2 등)을 연작 특집으로 병합했습니다.
   - 반대로 수년에 걸쳐 과도하게 하나로 묶여 있던 `무한상사` 등은 실제 방송 시기·서사별로 분리했습니다:
     - `sp-infinite-company-2011` (2011 야유회·오피스, 2화)
     - `sp-infinite-company-2012` (2012 연말정산·신년회, 2화)
     - `sp-infinite-company-gd-2012` (2012 신입사원 권지용, 2화)
     - `sp-infinite-company-2013` (2013 8주년 정리해고·뮤지컬, 3화)
     - `sp-infinite-company-2016` (2016 위기의 회사원, 4화)
   - 각 특집은 `Special.thumbnail_url`과 최대 4장의 `preview_thumbnails` / `preview_hq_thumbnails`를 보유하며(가용 특집 **279건**), 95개 특집에 검증된 대표 `playlist_id`가 연결됩니다.
2. **연속 시청 관계 (`EpisodeRelations`)**:
   - `prev_episode_id` / `next_episode_id`: 통산 `global_number` 기준 전후 회차 링크.
   - `sequel_ids`(**120화** 보유) 및 대칭 `related_special_ids`(**185화** 보유): 동일 프랜차이즈(`무한상사`, `가요제`, `달력`, `토토가`, `돈 가방을 갖고 튀어라`, `무인도`, `명수는 12살`, `못친소`, `하나마나` 등)를 상호 연결합니다.

---

## 5. 취향 고르기 5단계 스코어링 및 탐색 필터 (`tasteEngine.ts`, `OntologyExplorer.tsx`)

### 5.1 5단계 취향 스코어링 (`taste_questions` & `recommendByTaste`)
| 단계 | 질문 (`prompt_ko`) | 선택지 (`option_id`) | 핵심 태그 가중치 (`tag_weights`) |
| :--- | :--- | :--- | :--- |
| **Q1** | 오늘 끌리는 분위기는? | `dopamine_chase` / `comfort_meal` / `chaotic_skit` / `music_nostalgia` | `chase: 3.0, high_tension: 2.5, betrayal_mindgame: 2.0` / `comfort_laugh: 3.0, meal_companion: 2.5, talk_studio: 1.5` / `chaotic_absurd: 3.0, sitcom_skit: 2.5, character_chemistry: 1.5` / `music_festival: 3.0, nostalgic: 2.5, touching_warm: 2.0` |
| **Q2** | 지금 볼 호흡과 분량은? | `short_one_shot` / `weekend_binge` / `easy_background` | `meal_companion: 2.5, medium_engage: 1.0` / `binge_arc: 3.0, high_focus: 1.5, long_project: 1.5` / `background_easy: 3.0, late_night_chill: 2.0, comfort_laugh: 1.5` |
| **Q3** | 끌리는 멤버·케미 조합은? | `yoo_hawasu` / `scammer_line` / `guest_chemistry` / `all_members` | `yoo_jaeseok: 2.0, hawasu: 3.0, park_myungsoo: 1.5, jeong_junha: 1.5` / `nomad_chul: 3.0, no_hongchul: 2.5, haha: 2.0, betrayal_mindgame: 1.5` / `jeong_hyungdon: 2.0, character_chemistry: 2.5, music_festival: 1.5` / `group_all: 3.0, teamwork_crisis: 2.0` |
| **Q4** | 끌리는 시대 감성은? | `early_raw` / `golden_peak` / `mega_project` / `any_era` | `era_ids`: `["era-1-reckless", "era-2-unreasonable", "era-3-early-classic"]` / `["era-4-golden-6"]` / `["era-5-10th-anniv", "era-6-late-finale"]` / 전체(무가중) |
| **Q5** | 시청 필터 조건 | `exclude_watched`, `original_full_only` | 완료(`watched`) 회차 제외, `isOriginalFullStatus()` 기준 **`full_available` + `segmented_only`** 모두 포함 |

### 5.2 단편·시청 중 스킵·탐색기 규약
- **단편 에피소드 공정 경쟁 (`tasteEngine.ts`)**: `recommendByTaste()`는 `special.episode_count <= 1`인 단편 특집을 특집 분기에서 제외하고 `includeStandaloneEpisodes` 분기에서 단편 에피소드 후보로 평가해, 단편 명작도 연작 특집과 중복 없이 공정하게 순위에 오릅니다.
- **시청 중(`in_progress`) 파트 스킵**: `buildTasteRecommendationQueue()`와 홈의 `"안 본 화 큐"`는 `getWatchedPartKeySet(watchState)`를 `skipPartKeys`로 전달해 이미 체크한 파트를 건너뛰고 남은 파트부터 큐를 구성합니다.
- **가용성 보너스 및 타이브레이커**: `full_available` (`+0.6`), `segmented_only` (`+0.4`), `partial_available` (`+0.2`), `unavailable_on_youtube` (`-5.0`, `original_full_only` 활성 시 후보 제외). 동점 시 `AVAILABILITY_PRIORITY` → `firstGlobalNumber` → `id` 순으로 결정론적으로 정렬합니다.
- **탐색기(`OntologyExplorer.tsx`) 특집 필터·정렬·검색**:
  - `"원본 완편만"`(`onlyFullAvailable`) 토글은 `isOriginalFullStatus()`를 사용해 `full_available`과 `segmented_only`를 모두 포함합니다(현재 데이터 기준 총 **456화**).
  - 특집별 보기는 **규모 칩**(`전체` / `연작 특집(2화+)` / `단편`)과 **정렬 기준**(`방영순` / `최신순` / `화수순`)을 제공하며, 특집 검색 시 `title_ko`, `summary_ko`, 회차 제목(`title_ko`, `title_en`), `guests`, `cast_members`, `filming_locations`를 통합 검색합니다.
