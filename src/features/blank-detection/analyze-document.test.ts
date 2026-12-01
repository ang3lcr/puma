import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PageRenderQueue } from '../../pdf/page-render-queue';
import type { ProjectPage } from '../../store/project-store';
import { analyzeDocumentPages } from './analyze-document';

class TestWorker {
  terminate = vi.fn();
  postMessage = vi.fn();
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
}

const projectPage: ProjectPage = {
  id: 'document-1:page:1',
  documentId: 'document-1',
  sourcePageNumber: 1,
  rotationDeltaDegrees: 0,
  cropBox: null,
  duplicatedFromPageId: null,
  blankAnalysis: null,
  blankReviewDecision: null,
  orientationAnalysis: null,
  isDeleted: false,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('analyzeDocumentPages', () => {
  it('routes pages with annotations to review without rasterizing them', async () => {
    vi.stubGlobal('Worker', TestWorker);
    const page = {
      getAnnotations: vi.fn().mockResolvedValue([{ subtype: 'Link' }]),
      cleanup: vi.fn(),
    };
    const renderQueue = {
      enqueue: vi.fn(),
    } as unknown as PageRenderQueue;
    const onPageAnalysis = vi.fn();

    await analyzeDocumentPages({
      document: { getPage: vi.fn().mockResolvedValue(page) } as unknown as PDFDocumentProxy,
      pages: [projectPage],
      renderQueue,
      signal: new AbortController().signal,
      onPageAnalysis,
      onProgress: vi.fn(),
    });

    expect(onPageAnalysis).toHaveBeenCalledWith(projectPage.id, {
      status: 'needs-review',
      reason: 'annotation-present',
      confidence: null,
      foregroundPixelCount: null,
      foregroundPixelRatio: null,
    });
    expect(renderQueue.enqueue).not.toHaveBeenCalled();
    expect(page.cleanup).toHaveBeenCalledOnce();
  });

  it('analyzes every supplied page in order and reports a failed page without skipping the rest', async () => {
    vi.stubGlobal('Worker', TestWorker);
    const pages = [1, 2, 3, 4].map((sourcePageNumber) => ({
      ...projectPage,
      id: `document-1:page:${sourcePageNumber}`,
      sourcePageNumber,
    }));
    const pdfPages = new Map(
      [1, 2, 4].map((pageNumber) => [
        pageNumber,
        {
          getAnnotations: vi.fn().mockResolvedValue([{ subtype: 'Link' }]),
          cleanup: vi.fn(),
        },
      ]),
    );
    const getPage = vi.fn(async (pageNumber: number) => {
      if (pageNumber === 3) throw new Error('page load failed');
      const page = pdfPages.get(pageNumber);
      if (!page) throw new Error(`Missing test page ${pageNumber}`);
      return page;
    });
    const onPageAnalysis = vi.fn();
    const onProgress = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      analyzeDocumentPages({
        document: { getPage } as unknown as PDFDocumentProxy,
        pages,
        renderQueue: { enqueue: vi.fn() } as unknown as PageRenderQueue,
        signal: new AbortController().signal,
        onPageAnalysis,
        onProgress,
      }),
    ).resolves.toBe('completed');

    expect(getPage.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(onPageAnalysis.mock.calls.map(([pageId]) => pageId)).toEqual(
      pages.map((page) => page.id),
    );
    expect(onPageAnalysis.mock.calls[2]?.[1]).toMatchObject({
      status: 'needs-review',
      reason: 'analysis-error',
    });
    expect(onProgress.mock.calls.map(([progress]) => progress.completed)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it('stops after cancellation while annotations are being read', async () => {
    vi.stubGlobal('Worker', TestWorker);
    let resolveAnnotations: ((value: never[]) => void) | undefined;
    const annotations = new Promise<never[]>((resolve) => {
      resolveAnnotations = resolve;
    });
    const page = {
      getAnnotations: vi.fn(() => annotations),
      cleanup: vi.fn(),
    };
    const controller = new AbortController();
    const onPageAnalysis = vi.fn();

    const result = analyzeDocumentPages({
      document: {
        getPage: vi.fn().mockResolvedValue(page),
      } as unknown as PDFDocumentProxy,
      pages: [projectPage],
      renderQueue: { enqueue: vi.fn() } as unknown as PageRenderQueue,
      signal: controller.signal,
      onPageAnalysis,
      onProgress: vi.fn(),
    });

    await vi.waitFor(() => {
      expect(page.getAnnotations).toHaveBeenCalledOnce();
    });
    controller.abort();
    resolveAnnotations?.([]);

    await expect(result).resolves.toBe('cancelled');
    expect(page.cleanup).toHaveBeenCalledOnce();
    expect(onPageAnalysis).not.toHaveBeenCalled();
  });
});
