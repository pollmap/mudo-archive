import type { SeriesEntryUnit } from '../types/archive';

function defaultRng(): number {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = defaultRng
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const clamped = raw >= 1 ? 0.999999999999 : raw < 0 ? 0 : raw;
    const j = Math.floor(clamped * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

interface UnitKeys {
  id: string;
  specialId: string | null;
  seriesGroupId: string | null;
  eraId: string;
  year: string;
  primaryFormat: string | undefined;
}

function extractUnitKeys(unit: SeriesEntryUnit): UnitKeys {
  return {
    id: unit.id,
    specialId: unit.special?.special_id ?? unit.entryEpisode.special_id ?? null,
    seriesGroupId: unit.special?.series_group_id ?? null,
    eraId: unit.eraId || unit.entryEpisode.era_id || '',
    year: unit.entryEpisode.air_date.slice(0, 4),
    primaryFormat:
      unit.primaryFormat ??
      unit.special?.ontology.format[0] ??
      unit.entryEpisode.ontology.format[0],
  };
}

function isUnitArray(
  value: SeriesEntryUnit | readonly SeriesEntryUnit[] | null | undefined
): value is readonly SeriesEntryUnit[] {
  return Array.isArray(value);
}

/**
 * Reorders a shuffled list of SeriesEntryUnits using:
 * 1) A greedy sliding-window diversity scorer (`window = min(5, pool.length - 1)`)
 *    that penalizes collisions on `special_id`, `series_group_id`, `eraId`, `year`, and `primaryFormat`.
 * 2) Per-6-card-chunk format/era/year/series-group balancing (soft cap/interleaving)
 *    so high-frequency categories (e.g. sitcom_skit 43%, era-4/5 60%) do not cluster in a 6-card draw.
 * 3) Cross-batch `recentHistory` awareness so items picked in the previous batch are pushed
 *    after position 6 on `refill()` when pool size allows, while strictly preventing immediate repeats.
 */
export function applyDiversitySpacing(
  units: readonly SeriesEntryUnit[],
  lastPicked?: SeriesEntryUnit | readonly SeriesEntryUnit[] | null
): SeriesEntryUnit[] {
  const n = units.length;
  if (n <= 1) {
    return [...units];
  }

  const history: SeriesEntryUnit[] = isUnitArray(lastPicked)
    ? [...lastPicked]
    : lastPicked
      ? [lastPicked]
      : [];

  const historyKeys = history.map(extractUnitKeys);
  const immediatePrev = historyKeys.length > 0 ? historyKeys[historyKeys.length - 1] : null;
  const recentIdSet = new Set(historyKeys.map((h) => h.id));

  const remaining = units.map((unit) => ({
    unit,
    keys: extractUnitKeys(unit),
  }));

  const placed: Array<{ unit: SeriesEntryUnit; keys: UnitKeys }> = [];
  const windowSize = Math.min(5, n - 1);

  // Track remaining supply counts for proportional pacing and pigeonhole urgency.
  const specialCounts = new Map<string, number>();
  const formatCounts = new Map<string, number>();
  const eraCounts = new Map<string, number>();
  const yearCounts = new Map<string, number>();
  for (const item of remaining) {
    if (item.keys.specialId) {
      specialCounts.set(item.keys.specialId, (specialCounts.get(item.keys.specialId) ?? 0) + 1);
    }
    if (item.keys.primaryFormat) {
      formatCounts.set(
        item.keys.primaryFormat,
        (formatCounts.get(item.keys.primaryFormat) ?? 0) + 1
      );
    }
    if (item.keys.eraId) {
      eraCounts.set(item.keys.eraId, (eraCounts.get(item.keys.eraId) ?? 0) + 1);
    }
    if (item.keys.year) {
      yearCounts.set(item.keys.year, (yearCounts.get(item.keys.year) ?? 0) + 1);
    }
  }

  for (let pos = 0; pos < n; pos += 1) {
    const chunkStart = Math.floor(pos / 6) * 6;
    const chunkItems = placed.slice(chunkStart, pos);
    const chunkTargetSize = Math.min(6, n - chunkStart);
    const remLen = remaining.length;

    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let idx = 0; idx < remLen; idx += 1) {
      const cand = remaining[idx].keys;
      let score = 0;

      // Proportional chunk targets & soft caps based on remaining pool share
      const remFmtCount = cand.primaryFormat ? (formatCounts.get(cand.primaryFormat) ?? 0) : 0;
      const remFormatShare = remFmtCount / remLen;
      const targetFmtPerChunk = chunkTargetSize * remFormatShare;
      const fmtSoftCap =
        remFormatShare <= 0.46
          ? Math.max(1, Math.floor(targetFmtPerChunk + 0.2))
          : Math.max(2, Math.ceil(targetFmtPerChunk));

      const remEraCount = cand.eraId ? (eraCounts.get(cand.eraId) ?? 0) : 0;
      const remEraShare = remEraCount / remLen;
      const targetEraPerChunk = chunkTargetSize * remEraShare;
      const eraSoftCap = Math.max(2, Math.ceil(targetEraPerChunk));

      let spInChunk = 0;
      let sgInChunk = 0;
      let fmtInChunk = 0;
      let yrInChunk = 0;
      let eraInChunk = 0;

      for (const placedItem of chunkItems) {
        const pk = placedItem.keys;
        if (cand.specialId && pk.specialId === cand.specialId) spInChunk += 1;
        if (cand.seriesGroupId && pk.seriesGroupId === cand.seriesGroupId) sgInChunk += 1;
        if (cand.primaryFormat && pk.primaryFormat === cand.primaryFormat) fmtInChunk += 1;
        if (cand.year && pk.year === cand.year) yrInChunk += 1;
        if (cand.eraId && pk.eraId === cand.eraId) eraInChunk += 1;
      }

      // 1. Hard guard against immediate repeat across refill boundary
      if (pos === 0 && immediatePrev) {
        if (cand.id === immediatePrev.id) {
          score += 1_000_000;
        }
        if (cand.specialId && immediatePrev.specialId && cand.specialId === immediatePrev.specialId) {
          score += 20_000;
        }
        if (
          cand.seriesGroupId &&
          immediatePrev.seriesGroupId &&
          cand.seriesGroupId === immediatePrev.seriesGroupId
        ) {
          score += 450;
        }
        if (cand.primaryFormat && immediatePrev.primaryFormat && cand.primaryFormat === immediatePrev.primaryFormat) {
          score += 350;
        }
        if (cand.year && immediatePrev.year && cand.year === immediatePrev.year) {
          score += 260;
        }
        if (cand.eraId && immediatePrev.eraId && cand.eraId === immediatePrev.eraId) {
          score += 180;
        }
      }

      // 2. Push recentHistory items past the first 6-card chunk on refill()
      if (pos < 6 && recentIdSet.has(cand.id)) {
        score += 100_000;
      }

      // 3. Sliding-window diversity scorer over the last `windowSize` placed items
      for (let d = 1; d <= windowSize; d += 1) {
        const prevIdx = pos - d;
        if (prevIdx < 0) break;
        const prev = placed[prevIdx].keys;
        const weight = (windowSize + 1 - d) / windowSize;

        if (cand.id === prev.id) {
          score += 50_000 * weight;
        }
        if (cand.specialId && prev.specialId && cand.specialId === prev.specialId) {
          score += 20_000 * weight;
        }
        if (cand.seriesGroupId && prev.seriesGroupId && cand.seriesGroupId === prev.seriesGroupId) {
          score += 450 * weight;
        }
        if (cand.primaryFormat && prev.primaryFormat && cand.primaryFormat === prev.primaryFormat) {
          // Keep d=1 immediate adjacency penalty, while only applying d>=2 window penalty
          // once the chunk's proportional format target has been reached.
          if (d === 1 || fmtInChunk >= fmtSoftCap) {
            score += 360 * weight;
          }
        }
        if (cand.year && prev.year && cand.year === prev.year) {
          score += 260 * weight;
        }
        if (cand.eraId && prev.eraId && cand.eraId === prev.eraId) {
          if (d === 1 || eraInChunk >= eraSoftCap) {
            score += 200 * weight;
          }
        }
      }

      // 4. Per-6-card-chunk proportional pacing & soft cap balancing
      if (spInChunk > 0) score += 12_000 * spInChunk;
      if (sgInChunk > 0) score += sgInChunk >= 2 ? 1_600 * sgInChunk : 320;
      if (yrInChunk > 0) score += yrInChunk >= 2 ? 900 * yrInChunk : 150;

      if (cand.primaryFormat) {
        if (fmtInChunk >= fmtSoftCap) {
          score += 1_500 * (fmtInChunk - fmtSoftCap + 1);
        } else {
          // Proportional pacing bonus so high-share formats (e.g. 43% sitcom_skit)
          // drain steadily at ~2-3 per chunk instead of pooling into 6/6 at cycle tail.
          score -= Math.round((targetFmtPerChunk - fmtInChunk) * 260);
        }
      }

      if (cand.eraId) {
        if (eraInChunk >= eraSoftCap) {
          score += 1_100 * (eraInChunk - eraSoftCap + 1);
        } else {
          score -= Math.round((targetEraPerChunk - eraInChunk) * 140);
        }
      }

      // 5. Pigeonhole urgency: if a group strictly exceeds floor(remLen / 2) and does NOT
      //    collide with the immediate predecessor, picking it now prevents a mathematically
      //    guaranteed adjacent collision later in the tail.
      const prevPlaced = pos > 0 ? placed[pos - 1].keys : immediatePrev;
      const strictMajority = Math.floor(remLen / 2) + 1;
      if (
        cand.specialId &&
        (specialCounts.get(cand.specialId) ?? 0) >= strictMajority &&
        (!prevPlaced || prevPlaced.specialId !== cand.specialId)
      ) {
        score -= 50_000;
      }
      if (
        cand.primaryFormat &&
        (formatCounts.get(cand.primaryFormat) ?? 0) >= strictMajority &&
        (!prevPlaced || prevPlaced.primaryFormat !== cand.primaryFormat)
      ) {
        score -= 3_000;
      }
      if (
        cand.year &&
        (yearCounts.get(cand.year) ?? 0) >= strictMajority &&
        (!prevPlaced || prevPlaced.year !== cand.year)
      ) {
        score -= 2_500;
      }

      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    placed.push(chosen);

    if (chosen.keys.specialId) {
      specialCounts.set(
        chosen.keys.specialId,
        Math.max(0, (specialCounts.get(chosen.keys.specialId) ?? 1) - 1)
      );
    }
    if (chosen.keys.primaryFormat) {
      formatCounts.set(
        chosen.keys.primaryFormat,
        Math.max(0, (formatCounts.get(chosen.keys.primaryFormat) ?? 1) - 1)
      );
    }
    if (chosen.keys.eraId) {
      eraCounts.set(
        chosen.keys.eraId,
        Math.max(0, (eraCounts.get(chosen.keys.eraId) ?? 1) - 1)
      );
    }
    if (chosen.keys.year) {
      yearCounts.set(
        chosen.keys.year,
        Math.max(0, (yearCounts.get(chosen.keys.year) ?? 1) - 1)
      );
    }
  }

  return placed.map((item) => item.unit);
}

export interface ShuffleBag {
  next(): SeriesEntryUnit | null;
  drawMany(count: number): SeriesEntryUnit[];
  remaining(): number;
  reset(): void;
}

export function createShuffleBag(
  units: readonly SeriesEntryUnit[],
  rng: () => number = defaultRng
): ShuffleBag {
  const pool: SeriesEntryUnit[] = [];
  const seenPoolIds = new Set<string>();
  for (const unit of units) {
    if (!seenPoolIds.has(unit.id)) {
      seenPoolIds.add(unit.id);
      pool.push(unit);
    }
  }

  const maxHistory = Math.min(6, Math.floor(pool.length / 2));
  let bag: SeriesEntryUnit[] = [];
  let cursor = 0;
  let recentHistory: SeriesEntryUnit[] = [];
  let lastBatchIds = new Set<string>();

  const recordPick = (picked: SeriesEntryUnit) => {
    if (maxHistory <= 0) {
      recentHistory = pool.length > 0 ? [picked] : [];
      return;
    }
    recentHistory = [...recentHistory.filter((u) => u.id !== picked.id), picked];
    if (recentHistory.length > maxHistory) {
      recentHistory = recentHistory.slice(recentHistory.length - maxHistory);
    }
  };

  const refill = () => {
    if (pool.length === 0) {
      bag = [];
      cursor = 0;
      return;
    }
    const shuffled = fisherYatesShuffle(pool, rng);
    bag = applyDiversitySpacing(shuffled, recentHistory);
    cursor = 0;
  };

  refill();

  const next = (): SeriesEntryUnit | null => {
    if (pool.length === 0) return null;
    if (cursor >= bag.length) {
      refill();
    }
    const picked = bag[cursor];
    cursor += 1;
    recordPick(picked);
    lastBatchIds = new Set([picked.id]);
    return picked;
  };

  const drawMany = (count: number): SeriesEntryUnit[] => {
    if (pool.length === 0 || !Number.isFinite(count) || count <= 0) {
      return [];
    }

    const take = Math.min(Math.floor(count), pool.length);
    const avoidPrevBatch =
      lastBatchIds.size > 0 && pool.length >= lastBatchIds.size + take;
    const drawn: SeriesEntryUnit[] = [];
    const seenIds = new Set<string>();

    while (drawn.length < take) {
      if (cursor >= bag.length) {
        refill();
      }

      const currentId = bag[cursor].id;
      const collidesCurrent = seenIds.has(currentId);
      const collidesPrevBatch = avoidPrevBatch && lastBatchIds.has(currentId);

      if (collidesCurrent || collidesPrevBatch) {
        let replacementIdx = -1;
        for (let k = cursor + 1; k < bag.length; k += 1) {
          const candId = bag[k].id;
          if (!seenIds.has(candId) && (!avoidPrevBatch || !lastBatchIds.has(candId))) {
            replacementIdx = k;
            break;
          }
        }
        if (replacementIdx !== -1) {
          [bag[cursor], bag[replacementIdx]] = [bag[replacementIdx], bag[cursor]];
        } else if (collidesCurrent) {
          refill();
          continue;
        }
      }

      const picked = bag[cursor];
      cursor += 1;
      recordPick(picked);
      seenIds.add(picked.id);
      drawn.push(picked);
    }

    lastBatchIds = new Set(drawn.map((u) => u.id));
    return drawn;
  };

  const remaining = (): number => Math.max(0, bag.length - cursor);

  const reset = (): void => {
    recentHistory = [];
    lastBatchIds = new Set();
    refill();
  };

  return {
    next,
    drawMany,
    remaining,
    reset,
  };
}
