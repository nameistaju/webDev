import type {
  CloneJobSnapshot,
  ClonedAssetItem,
  ExtractedCardIR,
  ExtractedInteractiveBlockIR,
  ExtractedNavLinkIR,
  ExtractedPageIR,
  ExtractedSectionIR,
  GeneratedProjectFileEntry,
} from '@wis/shared-types';
import { generateReactViteProject } from '@wis/shared-utils';
import { zipSync, strToU8 } from 'fflate';
import { downloadBlob, downloadTextBlob } from '../shared/download.js';

function sanitizeSvg(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .slice(0, 12_000);
}

export function runStandaloneCurrentPageClone(doc: Document, win: Window): CloneJobSnapshot {
  const currentUrl = win.location.href;
  const originUrl = new URL(currentUrl);
  const warnings: string[] = [
    'Generated via Extension Standalone Mode (Current Page Only). Multi-page Playwright crawling, CORS-free asset bundling, and Playwright visual fidelity diffing require the optional Local Companion.',
  ];
  const unsupported: string[] = [];

  const resolveAbs = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#')) return null;
    try {
      const u = new URL(trimmed, doc.baseURI || currentUrl);
      return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'data:'
        ? u.href
        : null;
    } catch {
      return null;
    }
  };

  const bodyStyle = doc.body ? win.getComputedStyle(doc.body) : null;
  const htmlStyle = win.getComputedStyle(doc.documentElement);
  const themeBackground =
    bodyStyle && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ? bodyStyle.backgroundColor
      : htmlStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
        ? htmlStyle.backgroundColor
        : '#0f172a';
  const themeText = bodyStyle?.color || '#f8fafc';

  const cssVariables: { name: string; value: string }[] = [];
  const varSeen = new Set<string>();
  const mediaQueries: string[] = [];
  let corsSheets = 0;

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if ('selectorText' in rule && (rule as CSSStyleRule).selectorText === ':root') {
          const styleRule = rule as CSSStyleRule;
          for (let i = 0; i < styleRule.style.length; i += 1) {
            const prop = styleRule.style.item(i);
            if (prop.startsWith('--') && !varSeen.has(prop) && cssVariables.length < 32) {
              varSeen.add(prop);
              cssVariables.push({
                name: prop,
                value: styleRule.style.getPropertyValue(prop).trim(),
              });
            }
          }
        } else if (
          'media' in rule &&
          (rule as CSSMediaRule).conditionText &&
          mediaQueries.length < 16
        ) {
          mediaQueries.push((rule as CSSMediaRule).conditionText);
        }
      }
    } catch {
      corsSheets += 1;
    }
  }
  if (corsSheets > 0) {
    warnings.push(`${corsSheets} cross-origin stylesheet(s) blocked CSSOM inspection due to CORS.`);
  }

  const navLinks: ExtractedNavLinkIR[] = [];
  for (const a of Array.from(
    doc.querySelectorAll<HTMLAnchorElement>('header a[href], nav a[href]'),
  ).slice(0, 10)) {
    if (a.closest('web-inspector-studio-host')) continue;
    const abs = resolveAbs(a.getAttribute('href'));
    if (!abs) continue;
    navLinks.push({
      label: (a.textContent ?? '').trim().slice(0, 40) || a.pathname,
      href: abs,
      targetRoute: abs.startsWith(originUrl.origin) ? new URL(abs).pathname : null,
      isExternal: !abs.startsWith(originUrl.origin),
    });
  }

  const assetUrls = new Set<string>();
  const assets: ClonedAssetItem[] = [];
  const registerRemoteAsset = (url: string | null, category: ClonedAssetItem['category']) => {
    if (!url || assetUrls.has(url)) return;
    assetUrls.add(url);
    assets.push({
      id: `ext-asset-${assets.length + 1}`,
      sourceUrl: url,
      localPath: null,
      category,
      mimeType: null,
      byteSize: 0,
      status: 'remote-reference',
      reason:
        'Remote URL preserved (standalone in-browser mode does not rewrite binary assets locally).',
    });
  };

  const rootContainer = doc.querySelector('main') ?? doc.body;
  const candidateEls = rootContainer
    ? Array.from(rootContainer.children).filter((el) => {
        const tag = el.tagName.toLowerCase();
        if (
          tag === 'script' ||
          tag === 'style' ||
          tag === 'noscript' ||
          tag === 'footer' ||
          tag === 'web-inspector-studio-host'
        ) {
          return false;
        }
        return true;
      })
    : [];

  const secList =
    candidateEls.length > 0 ? candidateEls.slice(0, 14) : rootContainer ? [rootContainer] : [];
  const sections: ExtractedSectionIR[] = [];

  for (let i = 0; i < secList.length; i += 1) {
    const el = secList[i];
    if (!el || el.tagName === 'WEB-INSPECTOR-STUDIO-HOST') continue;
    const st = win.getComputedStyle(el);
    const hEl = el.querySelector('h1, h2, h3');
    const heading = (hEl?.textContent ?? '').trim().slice(0, 120);
    const paragraphs = Array.from(el.querySelectorAll('p'))
      .map((p) => (p.textContent ?? '').trim())
      .filter(Boolean)
      .slice(0, 6);

    const media: ExtractedSectionIR['media'][number][] = [];
    for (const img of Array.from(el.querySelectorAll<HTMLImageElement>('img')).slice(0, 8)) {
      const abs = resolveAbs(img.currentSrc || img.getAttribute('src'));
      if (abs) {
        registerRemoteAsset(abs, 'image');
        media.push({
          kind: 'image',
          src: abs,
          alt: img.alt || '',
          width: img.naturalWidth || 320,
          height: img.naturalHeight || 200,
          objectFit: 'cover',
        });
      }
    }
    for (const svg of Array.from(el.querySelectorAll<SVGSVGElement>('svg')).slice(0, 4)) {
      media.push({
        kind: 'svg',
        src: null,
        alt: svg.getAttribute('aria-label') ?? 'Inline SVG',
        width: 24,
        height: 24,
        inlineSvg: sanitizeSvg(svg.outerHTML),
      });
    }

    const cards: ExtractedCardIR[] = [];
    for (const card of Array.from(el.querySelectorAll('article, [class*="card"]')).slice(0, 8)) {
      cards.push({
        heading: (card.querySelector('h2, h3, h4')?.textContent ?? 'Item').trim().slice(0, 80),
        body: (card.querySelector('p')?.textContent ?? '').trim().slice(0, 200),
        media: null,
        ctaLabel: null,
        ctaHref: null,
      });
    }

    const interactiveBlocks: ExtractedInteractiveBlockIR[] = [];
    if (el.querySelector('form')) {
      interactiveBlocks.push({
        kind: 'form',
        label: 'Visual Form Structure',
        items: [],
        reconstructed: false,
        note: 'Visual form structure only; backend handlers not reconstructed.',
      });
      unsupported.push('Form submissions and server endpoints are not reconstructed.');
    }

    if (heading || paragraphs.length > 0 || cards.length > 0 || media.length > 0) {
      sections.push({
        id: el.id || `section-${i + 1}`,
        semanticTag: 'section',
        role: i === 0 ? 'hero' : cards.length >= 2 ? 'grid' : 'content',
        heading: heading || `Section ${i + 1}`,
        subheading: '',
        paragraphs,
        listItems: [],
        buttons: [],
        media,
        cards,
        formFields: [],
        interactiveBlocks,
        layout: {
          display: st.display.includes('grid') ? 'grid' : 'block',
          direction: 'column',
          columns: 1,
          gap: '20px',
          padding: '32px 24px',
          maxWidth: '1160px',
          backgroundColor:
            st.backgroundColor !== 'rgba(0, 0, 0, 0)' ? st.backgroundColor : 'transparent',
          backgroundImage: 'none',
          textColor: st.color || themeText,
          borderRadius: st.borderRadius || '0px',
          boxShadow: 'none',
          border: 'none',
        },
        typography: {
          headingFont: bodyStyle?.fontFamily || 'system-ui, sans-serif',
          bodyFont: bodyStyle?.fontFamily || 'system-ui, sans-serif',
          headingSize: '28px',
          bodySize: '16px',
          lineHeight: '1.6',
        },
      });
    }
  }

  const pageIr: ExtractedPageIR = {
    url: currentUrl,
    normalizedUrl: currentUrl.split('#')[0] ?? currentUrl,
    routePath: '/',
    pageSlug: 'home',
    componentName: 'HomePage',
    title: doc.title || originUrl.hostname,
    description: '',
    depth: 0,
    themeBackground,
    themeText,
    accentColor: '#7c3aed',
    fontFamilies: [
      bodyStyle?.fontFamily?.split(',')[0]?.replace(/['"]/g, '').trim() || 'system-ui',
    ],
    cssVariables,
    mediaQueries,
    navLinks,
    footerLinks: [],
    footerText: (doc.querySelector('footer')?.textContent ?? '').trim().slice(0, 180),
    sections,
    assets,
    unsupportedBehaviors: Array.from(new Set(unsupported)),
    warnings,
  };

  const generated = generateReactViteProject({
    projectName: originUrl.hostname || 'cloned-website',
    inputUrl: currentUrl,
    finalUrl: currentUrl,
    mode: 'extension-fallback',
    scope: 'current-page',
    outputTarget: 'react-vite-ts',
    pages: [pageIr],
    assets,
    urlToLocalPath: new Map(),
    fidelity: {
      majorMismatches: [],
      missingAssets: assets.map((a) => a.sourceUrl),
      missingSections: [],
      responsiveDifferences: [],
      unsupportedBehaviors: Array.from(new Set(unsupported)),
      honestyNote:
        'Extension standalone mode exports current-page structure and remote asset URLs cleanly without Local Companion pixel-diff or binary downloads.',
    },
    reconstructedInteractions: ['Client-side navigation shell & mobile menu'],
    unsupportedBehaviors: Array.from(new Set(unsupported)),
    limitations: warnings,
  });

  const now = new Date().toISOString();
  return {
    jobId: `standalone-${Date.now().toString(36)}`,
    mode: 'extension-fallback',
    status: 'completed',
    stageMessage: 'Standalone current-page reconstruction complete.',
    inputUrl: currentUrl,
    finalUrl: currentUrl,
    currentUrl: null,
    createdAt: now,
    updatedAt: now,
    pagesDiscovered: 1,
    pagesProcessed: 1,
    pagesSucceeded: 1,
    pagesFailed: 0,
    assetsCollected: 0,
    assetsFailed: assets.length,
    outputDirectory: null,
    previewUrl: null,
    standalonePreviewHtml: generated.standalonePreviewHtml,
    zipAvailable: true,
    canRetryFailedPages: false,
    pages: [
      {
        url: currentUrl,
        normalizedUrl: pageIr.normalizedUrl,
        routePath: '/',
        title: pageIr.title,
        depth: 0,
        isNavLink: true,
        status: 'completed',
      },
    ],
    assets,
    files: generated.files,
    report: generated.report,
    warnings,
    errors: [],
  };
}

export function downloadFilesAsProjectZip(
  doc: Document,
  files: readonly GeneratedProjectFileEntry[],
  zipFilename = 'cloned-website.zip',
): boolean {
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) {
    const normalized = file.relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
    if (normalized.split('/').some((seg) => seg === '..' || seg === '.')) continue;
    entries[`cloned-website/${normalized}`] = strToU8(file.content);
  }
  const zipped = zipSync(entries, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  return downloadBlob(doc, zipFilename, blob, { fallbackName: 'cloned-website.zip' });
}

export function downloadBase64Zip(doc: Document, filename: string, base64: string): boolean {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/zip' });
  return downloadBlob(doc, filename, blob, { fallbackName: 'cloned-website.zip' });
}

export function downloadStandaloneHtml(
  doc: Document,
  htmlContent: string,
  filename = 'cloned-page.html',
): boolean {
  return downloadTextBlob(
    doc,
    filename,
    htmlContent,
    'text/html;charset=utf-8',
    'cloned-page.html',
  );
}
