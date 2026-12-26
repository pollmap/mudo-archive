import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Episode, OntologyConfig } from '../types/archive';
import { createEmptyWatchState } from '../lib/watchStore';
import DetailDrawer from '../components/DetailDrawer';
import { ThumbnailImage } from '../components/ThumbnailImage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DATA_DIR = path.resolve(__dirname, '../../../web/public/data');

function readPublicJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename), 'utf8')) as T;
}

describe('Gate 2 Challenger Visual & Layout Regressions', () => {
  afterEach(() => {
    cleanup();
  });

  it('compact ThumbnailImage with explicit width class (w-24/w-20) must not also include w-full that overrides it in Tailwind v4', () => {
    const { getByTestId } = render(
      <ThumbnailImage
        thumbnailUrl="https://i.ytimg.com/vi/1Bz9wuwhoQY/maxresdefault.jpg"
        alt="compact thumb"
        compact
        className="w-24 shrink-0 rounded-md"
        testId="compact-thumb"
      />
    );

    const el = getByTestId('compact-thumb');
    const classes = el.className.split(/\s+/);
    expect(classes).toContain('w-24');
    expect(classes).not.toContain('w-full');
  });

  it('DetailDrawer part thumbnail row preserves w-24 without w-full override clipping part labels', () => {
    const episodes = readPublicJson<Episode[]>('episodes.json');
    const ontology = readPublicJson<OntologyConfig>('ontology.json');
    const multiPartEp = episodes.find((e) => e.youtube.parts.length >= 2)!;

    const { getByTestId } = render(
      <DetailDrawer
        episode={multiPartEp}
        specialEpisodes={[multiPartEp]}
        relatedSpecials={[]}
        ontology={ontology}
        watchState={createEmptyWatchState()}
        urlMode="https"
        onClose={() => {}}
        onSelectEpisode={() => {}}
        onSelectSpecial={() => {}}
        onToggleWatched={() => {}}
        onTogglePartWatched={() => {}}
        onToggleBookmark={() => {}}
        onSelectOntologyTag={() => {}}
        onOpenQueueSheet={() => {}}
      />
    );

    const firstPartIdx = multiPartEp.youtube.parts[0].part_index;
    const thumbEl = getByTestId(`detail-part-thumb-${firstPartIdx}`);
    const classes = thumbEl.className.split(/\s+/);
    expect(classes).toContain('w-24');
    expect(classes).not.toContain('w-full');
  });
});
