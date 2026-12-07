import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomNodeRegistry } from '../../src/modules/dom-engine/index.js';
import {
  buildAssetsCsvExport,
  buildAssetsJsonExport,
  canAttemptAssetDownload,
  classifyByExtensionOrMime,
  classifyDownloadableLink,
  downloadSelectedAssetsZip,
  downloadSingleAsset,
  extractCssUrlTokens,
  filterAndSortAssets,
  parseSrcsetCandidates,
  resolveAssetUrl,
  sanitizeInlineSvg,
  scanPageAssets,
  toSafeSvgPreviewDataUri,
} from '../../src/modules/inspection-engine/index.js';

describe('Asset Intelligence Engine unit tests', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('normalizes relative, same-origin, cross-origin, data URI and rejects malformed or unsafe URLs', () => {
    const same = resolveAssetUrl(
      '/images/hero.png?w=600#ignored',
      'https://example.com/blog/',
      'https://example.com',
    );
    expect(same).toMatchObject({
      resolvedUrl: 'https://example.com/images/hero.png?w=600',
      filename: 'hero.png',
      extension: 'png',
      originRelation: 'same-origin',
    });

    const svgSprite = resolveAssetUrl(
      '/icons.svg#arrow-left',
      'https://example.com/',
      'https://example.com',
    );
    expect(svgSprite?.resolvedUrl).toBe('https://example.com/icons.svg#arrow-left');

    const cross = resolveAssetUrl(
      'https://cdn.other.net/photo.webp',
      'https://example.com/',
      'https://example.com',
    );
    expect(cross?.originRelation).toBe('cross-origin');

    const dataPng = resolveAssetUrl(
      'data:image/png;base64,iVBORw0KGgo=',
      'https://example.com/',
      'https://example.com',
    );
    expect(dataPng).toMatchObject({
      originRelation: 'data',
      extension: 'png',
      mimeType: 'image/png',
      byteSize: 8,
    });

    expect(
      resolveAssetUrl('javascript:alert(1)', 'https://example.com/', 'https://example.com'),
    ).toBeNull();
    expect(
      resolveAssetUrl('java\tscript:alert(1)', 'https://example.com/', 'https://example.com'),
    ).toBeNull();
    expect(
      resolveAssetUrl('data: text/html,<p>x</p>', 'https://example.com/', 'https://example.com'),
    ).toBeNull();
    expect(
      resolveAssetUrl(
        'data:text/html,<script>alert(1)</script>',
        'https://example.com/',
        'https://example.com',
      ),
    ).toBeNull();
    expect(resolveAssetUrl('   ', 'https://example.com/', 'https://example.com')).toBeNull();
    expect(
      resolveAssetUrl('http://[::invalid', 'https://example.com/', 'https://example.com'),
    ).toBeNull();
  });

  it('classifies raster, SVG, icons, fonts, video, audio, and avoids navigation false positives on links', () => {
    expect(classifyByExtensionOrMime('webp', null)).toBe('raster-image');
    expect(classifyByExtensionOrMime('avif', null)).toBe('raster-image');
    expect(classifyByExtensionOrMime('svg', null)).toBe('svg');
    expect(classifyByExtensionOrMime('ico', null)).toBe('icon');
    expect(classifyByExtensionOrMime('woff2', null)).toBe('font');
    expect(classifyByExtensionOrMime('mp4', null)).toBe('video');
    expect(classifyByExtensionOrMime('mp3', null)).toBe('audio');
    expect(classifyByExtensionOrMime('pdf', null)).toBe('document');

    expect(
      classifyDownloadableLink('https://example.com/docs/report.pdf', 'pdf', null, false),
    ).toBe('document');
    expect(
      classifyDownloadableLink('https://example.com/about.html', 'html', null, false),
    ).toBeNull();
    expect(classifyDownloadableLink('https://example.com/pricing', null, null, false)).toBeNull();
    expect(
      classifyDownloadableLink('https://example.com/files/archive.zip', 'zip', null, true),
    ).toBe('document');
  });

  it('parses multiple CSS background URLs cleanly and separates gradients from URLs', () => {
    const bg = `linear-gradient(135deg, #000, #fff), url('/a.png'), url("https://cdn.test/b.webp?v=2")`;
    expect(extractCssUrlTokens(bg)).toEqual(['/a.png', 'https://cdn.test/b.webp?v=2']);

    const srcset = 'data:image/png;base64,AAA== 1x, /hero-2x.webp 2x';
    expect(parseSrcsetCandidates(srcset)).toEqual(['data:image/png;base64,AAA==', '/hero-2x.webp']);

    const cdnSrcset = '/cdn/w_300,c_fill/hero.jpg 1x, /cdn/w_600,c_fill/hero.jpg 2x';
    expect(parseSrcsetCandidates(cdnSrcset)).toEqual([
      '/cdn/w_300,c_fill/hero.jpg',
      '/cdn/w_600,c_fill/hero.jpg',
    ]);
  });

  it('sanitizes inline SVG markup and generates safe data URI previews without scripts', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '2em');
    svg.setAttribute('onclick', 'alert(1)');
    svg.innerHTML =
      '<title>Logo</title><script>alert(1)</script><set attributeName="onmouseover" to="alert(1)" /><a href="java\tscript:alert(2)"><path d="M0 0h24v24z" onload="xss()" /></a>';
    document.body.appendChild(svg);

    const details = sanitizeInlineSvg(svg);
    expect(details.markup).not.toContain('<script');
    expect(details.markup).not.toContain('<set');
    expect(details.markup).not.toContain('onclick');
    expect(details.markup).not.toContain('onload');
    expect(details.markup).not.toContain('javascript:');
    expect(details.width).toBe(24);
    expect(details.height).toBe(24);
    expect(details.svgTitle).toBe('Logo');
    expect(details.viewBox).toBe('0 0 24 24');
    expect(details.byteSize).toBeGreaterThan(0);

    const uri = toSafeSvgPreviewDataUri(details.markup);
    expect(uri?.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
  });

  it('scans images, deduplicates URLs, extracts media, background-image, documents, and excludes extension UI', async () => {
    const linkIcon = document.createElement('link');
    linkIcon.rel = 'icon';
    linkIcon.href = '/favicon.ico';
    document.head.appendChild(linkIcon);

    document.body.innerHTML = `
      <img src="/logo.png" alt="Brand Logo" />
      <img src="/logo.png" loading="lazy" data-src="/lazy.webp" alt="Duplicate Logo" />
      <picture>
        <source srcset="/banner.avif 1x, /banner-2x.avif 2x" type="image/avif" />
        <img src="/banner.jpg" alt="Banner" />
      </picture>
      <div style="background-image: linear-gradient(#111, #222), url('/bg-pattern.png');">Hero</div>
      <div style="mask-image: url('/mask-shape.svg');">Masked</div>
      <svg viewBox="0 0 64 64" width="64" height="64" fill="#6366f1">
        <title>Brand Glyph</title>
        <desc>Hexagon emblem</desc>
        <path d="M0 0h64v64H0z" stroke="#10b981" />
      </svg>
      <video poster="/poster.jpg" src="/intro.mp4"></video>
      <audio src="/theme.mp3"></audio>
      <a href="/pricing">Pricing Page</a>
      <a href="/files/spec.pdf">Download Spec PDF</a>
      <div data-wis-ui="true">
        <img src="/extension-internal.png" alt="Should be excluded" />
      </div>
    `;

    const registry = new DomNodeRegistry();
    const result = await scanPageAssets(document, registry);

    expect(result.status).toBe('completed');
    expect(result.assets.some((a) => a.filename === 'extension-internal.png')).toBe(false);

    const logo = result.assets.find((a) => a.filename === 'logo.png');
    expect(logo).toBeTruthy();
    expect(logo?.occurrences).toBe(2);
    expect(logo?.category).toBe('raster-image');

    expect(result.assets.some((a) => a.filename === 'favicon.ico' && a.category === 'icon')).toBe(
      true,
    );
    expect(
      result.assets.some((a) => a.filename === 'banner.avif' && a.category === 'raster-image'),
    ).toBe(true);
    expect(
      result.assets.some(
        (a) => a.filename === 'bg-pattern.png' && a.category === 'background-image',
      ),
    ).toBe(true);
    const maskAsset = result.assets.find((a) => a.filename === 'mask-shape.svg');
    expect(maskAsset?.metadata.cssProperty).toBe('mask-image');
    const svgAsset = result.assets.find((a) => a.metadata.svgTitle === 'Brand Glyph');
    expect(svgAsset?.metadata.svgDescription).toBe('Hexagon emblem');
    expect(svgAsset?.metadata.svgColors).toContain('#6366f1');
    expect(svgAsset?.metadata.svgColors).toContain('#10b981');
    expect(result.assets.some((a) => a.filename === 'intro.mp4' && a.category === 'video')).toBe(
      true,
    );
    expect(result.assets.some((a) => a.filename === 'theme.mp3' && a.category === 'audio')).toBe(
      true,
    );
    expect(result.assets.some((a) => a.filename === 'spec.pdf' && a.category === 'document')).toBe(
      true,
    );
    expect(result.assets.some((a) => a.resolvedUrl.endsWith('/pricing'))).toBe(false);
  });

  it('extracts @font-face rules and reports cross-origin stylesheet failures honestly', async () => {
    const accessibleStyle = document.createElement('style');
    accessibleStyle.textContent = `
      @font-face {
        font-family: "InterVar";
        font-weight: 400;
        font-style: normal;
        src: url('/fonts/inter.woff2') format('woff2');
      }
    `;
    document.head.appendChild(accessibleStyle);
    const sampleP = document.createElement('p');
    sampleP.style.fontFamily = 'InterVar, sans-serif';
    sampleP.textContent = 'Sample copy';
    document.body.appendChild(sampleP);

    // Simulate CORS-blocked external stylesheet
    const corsSheet = {
      href: 'https://cdn.cors-blocked.test/fonts.css',
      get cssRules() {
        throw new DOMException('Cannot access rules', 'SecurityError');
      },
    } as unknown as CSSStyleSheet;

    const fakeStyleSheets = [...Array.from(document.styleSheets), corsSheet];
    Object.defineProperty(document, 'styleSheets', {
      configurable: true,
      get: () => fakeStyleSheets,
    });

    const registry = new DomNodeRegistry();
    const result = await scanPageAssets(document, registry);

    const font = result.assets.find((a) => a.category === 'font');
    expect(font?.metadata.fontFamily).toBe('InterVar');
    expect(font?.metadata.fontFormat).toBe('woff2');
    expect(font?.metadata.fontUsageCount).toBeGreaterThanOrEqual(1);
    expect(font?.metadata.fontSampleTags).toContain('p');
    expect(result.inaccessibleStylesheets).toContain('https://cdn.cors-blocked.test/fonts.css');
    expect(result.limitations.length).toBeGreaterThan(0);

    // Restore configurable property cleanup via delete if possible
    delete (document as { styleSheets?: unknown }).styleSheets;
  });

  it('supports dynamic DOM additions on rescan, search/filter/sort, exports, and scan cancellation', async () => {
    const img = document.createElement('img');
    img.src = '/initial.png';
    document.body.appendChild(img);

    const registry = new DomNodeRegistry();
    const controller = new AbortController();
    controller.abort();
    const cancelled = await scanPageAssets(document, registry, { signal: controller.signal });
    expect(cancelled.status).toBe('cancelled');

    const added = document.createElement('img');
    added.src = '/dynamic-hero.webp';
    added.alt = 'Dynamic Hero';
    document.body.appendChild(added);

    const full = await scanPageAssets(document, registry);
    expect(full.assets.some((a) => a.filename === 'dynamic-hero.webp')).toBe(true);

    const filtered = filterAndSortAssets(full.assets, {
      category: 'raster-image',
      search: 'Dynamic',
      sortBy: 'filename',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.filename).toBe('dynamic-hero.webp');

    expect(
      filterAndSortAssets(full.assets, {
        category: 'all',
        search: '',
        sortBy: 'discovery',
        format: 'WEBP',
      }),
    ).toHaveLength(1);
    expect(
      filterAndSortAssets(full.assets, {
        category: 'all',
        search: '',
        sortBy: 'size',
        fileSizeBucket: 'known',
      }),
    ).toHaveLength(0);
    expect(
      filterAndSortAssets(full.assets, {
        category: 'all',
        search: '',
        sortBy: 'occurrences',
        duplicateStatus: 'duplicates',
      }),
    ).toHaveLength(0);

    const csv = buildAssetsCsvExport(full.assets);
    expect(csv).toContain('"dynamic-hero.webp"');
    const json = JSON.parse(buildAssetsJsonExport(full)) as { assets: unknown[] };
    expect(json.assets.length).toBe(full.assets.length);

    expect(
      canAttemptAssetDownload({
        ...full.assets[0]!,
        subtype: 'icon-font',
        resolvedUrl: 'icon-font://fa|fa-star',
      }).supported,
    ).toBe(false);
  });

  it('prevents srcset double-counting, neutralizes CSV formulas, and rejects HTML responses on download', async () => {
    document.body.innerHTML = `
      <img src="/single.png" srcset="/single.png 1x, /single-2x.png 2x" alt="Single" />
    `;
    const registry = new DomNodeRegistry();
    const res = await scanPageAssets(document, registry);
    const singleImg = res.assets.find((a) => a.filename === 'single.png');
    expect(singleImg?.occurrences).toBe(1);
    const altVariant = res.assets.find((a) => a.filename === 'single-2x.png');
    expect(altVariant?.status).toBe('metadata-only');
    expect(altVariant?.naturalDimensions).toBeNull();

    const csv = buildAssetsCsvExport([
      {
        ...singleImg!,
        filename: ' =CMD()',
        altOrLabel: '+SUM(A1:A2)',
      },
    ]);
    expect(csv).toContain('"\' =CMD()"');
    expect(csv).toContain('"\'+SUM(A1:A2)"');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<html><body>Error page</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    );
    const dlOutcome = await downloadSingleAsset(document, singleImg!);
    expect(dlOutcome.ok).toBe(false);
    expect(dlOutcome.error).toContain('HTML page');

    // Bulk ZIP export skips duplicate resolvedUrls and reports partial failures honestly
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.endsWith('single.png')) {
        return Promise.resolve(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 }));
      }
      return Promise.resolve(new Response('', { status: 403 }));
    });
    fetchMock.mockClear();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:zip-test');
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
    try {
      const zipRes = await downloadSelectedAssetsZip(document, [
        singleImg!,
        { ...singleImg!, id: 'dup-entry-same-url' },
        altVariant!,
      ]);
      expect(zipRes.ok).toBe(true);
      expect(zipRes.exportedCount).toBe(1);
      expect(zipRes.failedCount).toBe(1);
      expect(zipRes.duplicateSkippedCount).toBe(1);
      expect(zipRes.partialFailure).toBe(true);
      expect(zipRes.warning).toContain('1 asset(s) failed');
      expect(zipRes.outcomes.some((o) => !o.ok)).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // Total failure when all assets fail must return ok: false
      fetchMock.mockResolvedValue(new Response('', { status: 404 }));
      const allFailZip = await downloadSelectedAssetsZip(document, [singleImg!]);
      expect(allFailZip.ok).toBe(false);
      expect(allFailZip.exportedCount).toBe(0);
      expect(allFailZip.failedCount).toBe(1);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
