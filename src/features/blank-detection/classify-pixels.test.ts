import { describe, expect, it } from 'vitest';
import { classifyPixelData } from './classify-pixels';

describe('classifyPixelData', () => {
  it('marks a uniformly white rendering as a likely blank page', () => {
    const pixels = createWhitePixels(100, 100);

    expect(classifyPixelData(pixels, 100, 100)).toEqual({
      status: 'likely-blank',
      reason: 'no-visible-content',
      confidence: null,
      foregroundPixelCount: 0,
      foregroundPixelRatio: 0,
    });
  });

  it('treats a uniform light-gray scan background as blank', () => {
    const pixels = createSolidPixels(100, 100, 244);

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'likely-blank',
      reason: 'no-visible-content',
      foregroundPixelCount: 0,
      foregroundPixelRatio: 0,
    });
  });

  it('detects dark marks by contrast against a light-gray scan background', () => {
    const pixels = createSolidPixels(100, 100, 244);
    setForegroundPixels(pixels, Array.from({ length: 10 }, (_, index) => index));

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'content-detected',
      reason: 'visible-content',
      foregroundPixelCount: 10,
      foregroundPixelRatio: 0.001,
    });
  });

  it('sends dark or ambiguous page backgrounds to manual review', () => {
    const pixels = createSolidPixels(100, 100, 80);

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'needs-review',
      reason: 'ambiguous-background',
    });
  });

  it('ignores a few isolated scan specks on an otherwise white page', () => {
    const pixels = createWhitePixels(100, 100);
    setForegroundPixels(pixels, [5050, 1010]);

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'likely-blank',
      reason: 'no-visible-content',
      foregroundPixelCount: 2,
      foregroundPixelRatio: 0.0002,
    });
  });

  it('routes a broader sparse mark pattern to manual review', () => {
    const pixels = createWhitePixels(100, 100);
    setForegroundPixels(pixels, [5050, 1010, 3030, 7070, 2020, 8080]);

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'needs-review',
      reason: 'sparse-content',
      confidence: null,
      foregroundPixelCount: 6,
      foregroundPixelRatio: 0.0006,
    });
  });

  it('uses sensitivity to catch faint marks that would otherwise look blank', () => {
    const pixels = createWhitePixels(100, 100);
    setGrayPixels(pixels, Array.from({ length: 10 }, (_, index) => index), 240);

    expect(classifyPixelData(pixels, 100, 100, 0).status).toBe('likely-blank');
    expect(classifyPixelData(pixels, 100, 100, 100).status).toBe(
      'content-detected',
    );
  });

  it('identifies substantial visible content without recommending deletion', () => {
    const pixels = createWhitePixels(100, 100);
    setForegroundPixels(pixels, Array.from({ length: 10 }, (_, index) => index));

    expect(classifyPixelData(pixels, 100, 100)).toMatchObject({
      status: 'content-detected',
      reason: 'visible-content',
      confidence: null,
      foregroundPixelCount: 10,
      foregroundPixelRatio: 0.001,
    });
  });

  it('rejects invalid raster dimensions', () => {
    expect(() => classifyPixelData(new Uint8ClampedArray(4), 0, 1)).toThrow(
      'Blank detection received invalid pixel dimensions.',
    );
    expect(() => classifyPixelData(new Uint8ClampedArray(8), 1, 1)).toThrow(
      'Blank detection received invalid pixel dimensions.',
    );
  });
});

function createWhitePixels(width: number, height: number): Uint8ClampedArray {
  return createSolidPixels(width, height, 255);
}

function createSolidPixels(
  width: number,
  height: number,
  level: number,
): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = level;
    pixels[offset + 1] = level;
    pixels[offset + 2] = level;
    pixels[offset + 3] = 255;
  }
  return pixels;
}

function setForegroundPixels(
  pixels: Uint8ClampedArray,
  pixelIndexes: readonly number[],
): void {
  for (const index of pixelIndexes) {
    const offset = index * 4;
    pixels[offset] = 0;
    pixels[offset + 1] = 0;
    pixels[offset + 2] = 0;
  }
}

function setGrayPixels(
  pixels: Uint8ClampedArray,
  pixelIndexes: readonly number[],
  level: number,
): void {
  for (const index of pixelIndexes) {
    const offset = index * 4;
    pixels[offset] = level;
    pixels[offset + 1] = level;
    pixels[offset + 2] = level;
  }
}
