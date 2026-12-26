import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildThumbnailCandidateList,
  ThumbnailImage,
} from '../components/ThumbnailImage';

describe('Black-box ThumbnailImage Engine Acceptance', () => {
  afterEach(() => {
    cleanup();
  });

  it('deduplicates candidate cascade URLs so identical fallbacks are never retried twice', () => {
    expect(
      buildThumbnailCandidateList(
        'https://i.ytimg.com/vi/UHW8n2Dkji4/maxresdefault.jpg',
        'https://i.ytimg.com/vi/UHW8n2Dkji4/sddefault.jpg'
      )
    ).toEqual([
      'https://i.ytimg.com/vi/UHW8n2Dkji4/maxresdefault.jpg',
      'https://i.ytimg.com/vi/UHW8n2Dkji4/sddefault.jpg',
      'https://i.ytimg.com/vi/UHW8n2Dkji4/hqdefault.jpg',
      'https://i.ytimg.com/vi/UHW8n2Dkji4/mqdefault.jpg',
    ]);

    expect(
      buildThumbnailCandidateList(
        'https://i.ytimg.com/vi/UHW8n2Dkji4/sddefault.jpg',
        'https://i.ytimg.com/vi/UHW8n2Dkji4/sddefault.jpg'
      )
    ).toEqual([
      'https://i.ytimg.com/vi/UHW8n2Dkji4/sddefault.jpg',
      'https://i.ytimg.com/vi/UHW8n2Dkji4/hqdefault.jpg',
      'https://i.ytimg.com/vi/UHW8n2Dkji4/mqdefault.jpg',
    ]);
  });

  it('rejects 120x90 stub only when naturalWidth > 0, keeps jsdom naturalWidth === 0 safe, avoids scale-[1.34], and renders MudoArchivalCover with 0 broken <img>', () => {
    const { container } = render(
      <ThumbnailImage
        thumbnailUrl="https://i.ytimg.com/vi/cs1qOjUVq50/maxresdefault.jpg"
        hqThumbnailUrl="https://i.ytimg.com/vi/cs1qOjUVq50/sddefault.jpg"
        alt="박명수의 어떤가요"
        placeholderTitle="박명수의 어떤가요"
        formatId="music_festival"
        eraId="era-5-10th-anniv"
      />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('aspect-video');

    const img1 = container.querySelector('img') as HTMLImageElement;
    expect(img1).not.toBeNull();
    expect(img1.src).toBe('https://i.ytimg.com/vi/cs1qOjUVq50/maxresdefault.jpg');

    // jsdom default naturalWidth === 0 must NOT trigger stub rejection
    Object.defineProperty(img1, 'naturalWidth', { value: 0, configurable: true });
    Object.defineProperty(img1, 'naturalHeight', { value: 0, configurable: true });
    fireEvent.load(img1);
    expect((container.querySelector('img') as HTMLImageElement).src).toContain('/maxresdefault.jpg');

    // 120x90 YouTube grey stub -> must reject and advance to sddefault.jpg
    Object.defineProperty(img1, 'naturalWidth', { value: 120, configurable: true });
    Object.defineProperty(img1, 'naturalHeight', { value: 90, configurable: true });
    fireEvent.load(img1);

    const img2 = container.querySelector('img') as HTMLImageElement;
    expect(img2.src).toBe('https://i.ytimg.com/vi/cs1qOjUVq50/sddefault.jpg');

    // 4:3 sddefault (640x480) inside aspect-video -> gentle framing without scale-[1.34] over-zoom
    Object.defineProperty(img2, 'naturalWidth', { value: 640, configurable: true });
    Object.defineProperty(img2, 'naturalHeight', { value: 480, configurable: true });
    fireEvent.load(img2);
    expect(img2.className).not.toContain('scale-[1.34]');
    expect(img2.className).toContain('scale-[1.03]');

    // Exhaust cascade -> bespoke MudoArchivalCover fallback with 0 broken <img> elements
    fireEvent.error(img2);
    expect((container.querySelector('img') as HTMLImageElement).src).toContain('/hqdefault.jpg');
    fireEvent.error(container.querySelector('img')!);
    expect((container.querySelector('img') as HTMLImageElement).src).toContain('/mqdefault.jpg');
    fireEvent.error(container.querySelector('img')!);

    expect(container.querySelectorAll('img')).toHaveLength(0);
    const cover = container.querySelector('[role="img"]');
    expect(cover).not.toBeNull();
    expect(container.textContent).toContain('박명수의 어떤가요');
  });

  it('uses fillContainer 4:3 letterbox compensation without scale-[1.34]', () => {
    const { container } = render(
      <ThumbnailImage
        thumbnailUrl="https://i.ytimg.com/vi/bxGebtof9bA/sddefault.jpg"
        alt="분할 타일 썸네일"
        fillContainer
        compact
      />
    );

    const img = container.querySelector('img') as HTMLImageElement;
    Object.defineProperty(img, 'naturalWidth', { value: 640, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 480, configurable: true });
    fireEvent.load(img);

    expect(img.className).toContain('scale-[1.22]');
    expect(img.className).not.toContain('scale-[1.34]');
  });
});
