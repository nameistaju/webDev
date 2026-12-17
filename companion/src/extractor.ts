import type {
  ClonedAssetItem,
  ExtractedCardIR,
  ExtractedInteractiveBlockIR,
  ExtractedNavLinkIR,
  ExtractedPageIR,
  ExtractedSectionIR,
} from '@wis/shared-types';
import type { Page } from 'playwright';

export interface DiscoveredLinkCandidate {
  readonly url: string;
  readonly normalizedUrl: string;
  readonly routePath: string;
  readonly label: string;
  readonly isNavLink: boolean;
}

export interface BrowserExtractedPayload {
  readonly title: string;
  readonly description: string;
  readonly canonicalUrl?: string;
  readonly themeBackground: string;
  readonly themeText: string;
  readonly accentColor: string;
  readonly fontFamilies: readonly string[];
  readonly cssVariables: readonly { readonly name: string; readonly value: string }[];
  readonly mediaQueries: readonly string[];
  readonly navLinks: readonly ExtractedNavLinkIR[];
  readonly footerLinks: readonly ExtractedNavLinkIR[];
  readonly footerText: string;
  readonly sections: readonly ExtractedSectionIR[];
  readonly discoveredAssetUrls: readonly {
    readonly url: string;
    readonly category: ClonedAssetItem['category'];
    readonly width?: number;
    readonly height?: number;
  }[];
  readonly discoveredLinks: readonly DiscoveredLinkCandidate[];
  readonly unsupportedBehaviors: readonly string[];
  readonly warnings: readonly string[];
}

export function normalizeCrawlUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  parsed.hash = '';
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  parsed.pathname = pathname;
  // Sort query parameters deterministically for deduplication
  if (parsed.search) {
    const params = Array.from(parsed.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
    parsed.search = '';
    for (const [k, v] of params) {
      parsed.searchParams.append(k, v);
    }
  }
  return parsed.toString();
}

export function routePathFromUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  let p = parsed.pathname.replace(/\/+$/, '') || '/';
  if (p.endsWith('.html')) {
    p = p.slice(0, -5) || '/';
  }
  return p.startsWith('/') ? p : `/${p}`;
}

export function routePathToSlugAndComponent(routePath: string): {
  readonly slug: string;
  readonly componentName: string;
} {
  if (routePath === '/' || !routePath) {
    return { slug: 'home', componentName: 'HomePage' };
  }
  const cleanTokens = routePath
    .split('/')
    .flatMap((part) => part.split(/[^a-zA-Z0-9]+/))
    .filter(Boolean)
    .slice(0, 4);

  if (cleanTokens.length === 0) {
    return { slug: 'page', componentName: 'SubPage' };
  }

  const slug = cleanTokens.map((t) => t.toLowerCase()).join('-');
  const pascal = cleanTokens
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
    .join('');
  const safePascal = /^[A-Za-z]/.test(pascal) ? pascal : `Page${pascal}`;
  return {
    slug,
    componentName: `${safePascal}Page`,
  };
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(animate|set)\b[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(animate|set)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript|data:text\/html):/gi, '')
    .slice(0, 16_384);
}

export async function scrollPageForLazyAssets(page: Page): Promise<void> {
  try {
    const metrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement?.scrollHeight ?? 0,
      innerHeight: window.innerHeight || 800,
    }));
    const step = Math.max(400, metrics.innerHeight);
    const maxScroll = Math.min(metrics.scrollHeight, step * 5);
    for (let y = step; y <= maxScroll; y += step) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(180);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(120);
  } catch {
    // Non-fatal if page cannot scroll cleanly
  }
}

export async function extractPageIRWithPlaywright(
  page: Page,
  targetUrl: string,
  depth: number,
  options?: { readonly captureScreenshots?: boolean },
): Promise<ExtractedPageIR> {
  await scrollPageForLazyAssets(page);

  const payload = await page.evaluate((currentUrl): BrowserExtractedPayload => {
    const warnings: string[] = [];
    const unsupported: string[] = [];
    const originUrl = new URL(currentUrl);

    const resolveAbs = (raw: string | null | undefined): string | null => {
      if (!raw) return null;
      const trimmed = raw.trim();
      if (
        !trimmed ||
        trimmed.startsWith('data:') ||
        trimmed.startsWith('javascript:') ||
        trimmed.startsWith('#')
      ) {
        return null;
      }
      try {
        const u = new URL(trimmed, document.baseURI || currentUrl);
        if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
        return null;
      } catch {
        return null;
      }
    };

    const normalizeHref = (
      rawUrl: string,
    ): { url: string; normalizedUrl: string; routePath: string } => {
      const parsed = new URL(rawUrl);
      parsed.hash = '';
      const path = parsed.pathname.replace(/\/+$/, '') || '/';
      parsed.pathname = path;
      return {
        url: parsed.href,
        normalizedUrl: parsed.toString(),
        routePath: path.endsWith('.html') ? path.slice(0, -5) || '/' : path,
      };
    };

    const bodyStyle = document.body ? window.getComputedStyle(document.body) : null;
    const htmlStyle = window.getComputedStyle(document.documentElement);
    const themeBackground =
      bodyStyle && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
        ? bodyStyle.backgroundColor
        : htmlStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
          ? htmlStyle.backgroundColor
          : '#0f172a';
    const themeText = bodyStyle?.color || '#f8fafc';

    // Collect fonts & CSS vars & media queries from accessible stylesheets
    const fontSet = new Set<string>();
    if (bodyStyle?.fontFamily) {
      fontSet.add(bodyStyle.fontFamily.split(',')[0]?.replace(/['"]/g, '').trim() || 'system-ui');
    }
    const cssVariables: { name: string; value: string }[] = [];
    const varSeen = new Set<string>();
    const mediaQueries: string[] = [];
    const mqSeen = new Set<string>();
    const discoveredAssetUrls: {
      url: string;
      category: 'image' | 'svg' | 'font' | 'icon' | 'background' | 'media' | 'other';
      width?: number;
      height?: number;
    }[] = [];
    const assetSeen = new Set<string>();

    const addAsset = (
      url: string | null,
      category: 'image' | 'svg' | 'font' | 'icon' | 'background' | 'media' | 'other',
      width?: number,
      height?: number,
    ) => {
      if (!url || assetSeen.has(url)) return;
      assetSeen.add(url);
      discoveredAssetUrls.push({
        url,
        category,
        ...(typeof width === 'number' && width > 0 ? { width } : {}),
        ...(typeof height === 'number' && height > 0 ? { height } : {}),
      });
    };

    const extractUrlsFromCssValue = (val: string): string[] => {
      const out: string[] = [];
      const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
      let match: RegExpExecArray | null;
      while ((match = re.exec(val)) !== null) {
        if (match[2]) out.push(match[2]);
      }
      return out;
    };

    let unreadableSheets = 0;
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        const rules = sheet.cssRules;
        for (const rule of Array.from(rules)) {
          if (
            rule instanceof CSSStyleRule &&
            (rule.selectorText === ':root' || rule.selectorText === 'html')
          ) {
            for (let i = 0; i < rule.style.length; i += 1) {
              const prop = rule.style.item(i);
              if (prop.startsWith('--') && !varSeen.has(prop) && cssVariables.length < 48) {
                varSeen.add(prop);
                cssVariables.push({ name: prop, value: rule.style.getPropertyValue(prop).trim() });
              }
            }
          } else if (rule instanceof CSSFontFaceRule) {
            const src = rule.style.getPropertyValue('src');
            for (const u of extractUrlsFromCssValue(src)) {
              addAsset(resolveAbs(u), 'font');
            }
          } else if ('media' in rule && (rule as CSSMediaRule).conditionText) {
            const mq = (rule as CSSMediaRule).conditionText;
            if (!mqSeen.has(mq) && mediaQueries.length < 24) {
              mqSeen.add(mq);
              mediaQueries.push(mq);
            }
          }
        }
      } catch {
        unreadableSheets += 1;
      }
    }
    if (unreadableSheets > 0) {
      warnings.push(
        `${unreadableSheets} cross-origin stylesheet(s) restricted CSSOM rule access (CORS); fell back to computed element styles.`,
      );
    }

    // Collect icons / favicons
    for (const link of Array.from(document.querySelectorAll('link[rel*="icon"]'))) {
      addAsset(resolveAbs(link.getAttribute('href')), 'icon');
    }

    // Collect header nav & links
    const navLinks: ExtractedNavLinkIR[] = [];
    const navSeen = new Set<string>();
    const discoveredLinks: DiscoveredLinkCandidate[] = [];
    const linkSeen = new Set<string>();

    for (const anchor of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      const abs = resolveAbs(anchor.getAttribute('href'));
      if (!abs) continue;
      const u = new URL(abs);
      const sameOrigin = u.origin === originUrl.origin;
      const inNav = Boolean(anchor.closest('header, nav'));
      const label =
        (anchor.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) || u.pathname;
      const norm = normalizeHref(abs);

      if (inNav && !navSeen.has(abs) && navLinks.length < 14) {
        navSeen.add(abs);
        navLinks.push({
          label,
          href: abs,
          targetRoute: sameOrigin ? norm.routePath : null,
          isExternal: !sameOrigin,
        });
      }

      if (sameOrigin && !linkSeen.has(norm.normalizedUrl) && discoveredLinks.length < 80) {
        linkSeen.add(norm.normalizedUrl);
        discoveredLinks.push({
          url: norm.url,
          normalizedUrl: norm.normalizedUrl,
          routePath: norm.routePath,
          label,
          isNavLink: inNav,
        });
      }
    }

    // Footer links & copy
    const footerEl = document.querySelector('footer');
    const footerLinks: ExtractedNavLinkIR[] = [];
    if (footerEl) {
      for (const a of Array.from(footerEl.querySelectorAll<HTMLAnchorElement>('a[href]')).slice(
        0,
        12,
      )) {
        const abs = resolveAbs(a.getAttribute('href'));
        if (!abs) continue;
        const u = new URL(abs);
        const norm = normalizeHref(abs);
        footerLinks.push({
          label: (a.textContent ?? '').trim().slice(0, 40) || norm.routePath,
          href: abs,
          targetRoute: u.origin === originUrl.origin ? norm.routePath : null,
          isExternal: u.origin !== originUrl.origin,
        });
      }
    }
    const footerText = footerEl
      ? (footerEl.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 220)
      : '';

    // Detect interactive blocks & script-heavy behaviors cleanly
    const detectInteractiveBlocks = (container: Element): ExtractedInteractiveBlockIR[] => {
      const blocks: ExtractedInteractiveBlockIR[] = [];

      // Accordions (<details> or [aria-expanded])
      const detailsEls = Array.from(container.querySelectorAll('details'));
      if (detailsEls.length > 0) {
        blocks.push({
          kind: 'accordion',
          label: 'Accordion Section',
          items: detailsEls.slice(0, 8).map((d) => ({
            title: (d.querySelector('summary')?.textContent ?? 'Item').trim().slice(0, 80),
            content: (d.textContent ?? '')
              .replace(d.querySelector('summary')?.textContent ?? '', '')
              .trim()
              .slice(0, 320),
          })),
          reconstructed: true,
        });
      }

      // Tabs ([role="tablist"])
      for (const tablist of Array.from(container.querySelectorAll('[role="tablist"]')).slice(
        0,
        2,
      )) {
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
        const panelWrap = tablist.parentElement;
        const panels = panelWrap ? Array.from(panelWrap.querySelectorAll('[role="tabpanel"]')) : [];
        if (tabs.length >= 2) {
          blocks.push({
            kind: 'tabs',
            label: 'Interactive Tabs',
            items: tabs.slice(0, 6).map((tab, idx) => ({
              title: (tab.textContent ?? `Tab ${idx + 1}`).trim().slice(0, 40),
              content: (panels[idx]?.textContent ?? 'Tab panel content captured from page.')
                .trim()
                .slice(0, 320),
            })),
            reconstructed: true,
          });
        }
      }

      // Forms (visual structure only)
      const formEl = container.tagName === 'FORM' ? container : container.querySelector('form');
      if (formEl) {
        blocks.push({
          kind: 'form',
          label: 'Visual Form Structure',
          items: [],
          reconstructed: false,
          note: 'Visual form structure preserved only; server-side form submission and backend handlers are not reconstructed.',
        });
        unsupported.push(
          'Server-side form submission/authentication handlers were preserved visually without backend execution.',
        );
      }

      return blocks;
    };

    // Extract structured semantic content blocks from <main> or body top-level blocks
    const rootContainer = document.querySelector('main') ?? document.body;
    const rawCandidates = rootContainer
      ? Array.from(rootContainer.children).filter((el) => {
          const tag = el.tagName.toLowerCase();
          if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'footer') {
            return false;
          }
          if (tag === 'header' && rootContainer === document.body) return false;
          const rect = el.getBoundingClientRect();
          const st = window.getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden' && rect.height >= 16;
        })
      : [];

    const sectionElements =
      rawCandidates.length > 0 ? rawCandidates.slice(0, 18) : rootContainer ? [rootContainer] : [];
    const sections: ExtractedSectionIR[] = [];
    let detectedAccent = '#7c3aed';

    for (let sIdx = 0; sIdx < sectionElements.length; sIdx += 1) {
      const el = sectionElements[sIdx];
      if (!el) continue;
      const st = window.getComputedStyle(el);
      const tag = el.tagName.toLowerCase();
      const semanticTag: ExtractedSectionIR['semanticTag'] =
        tag === 'header' ||
        tag === 'nav' ||
        tag === 'main' ||
        tag === 'section' ||
        tag === 'article' ||
        tag === 'aside' ||
        tag === 'footer'
          ? tag
          : 'section';

      for (const bgUrl of extractUrlsFromCssValue(st.backgroundImage)) {
        addAsset(resolveAbs(bgUrl), 'background');
      }

      const headingEl = el.querySelector('h1, h2, h3');
      const heading = (headingEl?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
      const subEl = el.querySelector('h3, h4, .subtitle, [class*="lead"]');
      const subheading =
        subEl && subEl !== headingEl
          ? (subEl.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 200)
          : '';

      const paragraphs = Array.from(el.querySelectorAll('p'))
        .map((p) => (p.textContent ?? '').trim().replace(/\s+/g, ' '))
        .filter((t) => t.length > 0)
        .slice(0, 8)
        .map((t) => t.slice(0, 420));

      const listItems = Array.from(el.querySelectorAll('li'))
        .map((li) => (li.textContent ?? '').trim().replace(/\s+/g, ' '))
        .filter((t) => t.length > 0 && t.length < 180)
        .slice(0, 12);

      // Media inside section
      const media: ExtractedSectionIR['media'][number][] = [];
      for (const img of Array.from(el.querySelectorAll<HTMLImageElement>('img')).slice(0, 12)) {
        const abs = resolveAbs(
          img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src'),
        );
        const rect = img.getBoundingClientRect();
        const w = Math.round(img.naturalWidth || rect.width || 0);
        const h = Math.round(img.naturalHeight || rect.height || 0);
        if (abs) {
          addAsset(abs, 'image', w, h);
          media.push({
            kind: 'image',
            src: abs,
            alt: (img.getAttribute('alt') ?? '').slice(0, 120),
            width: w,
            height: h,
            objectFit: window.getComputedStyle(img).objectFit || 'cover',
          });
        }
      }
      for (const svg of Array.from(el.querySelectorAll<SVGSVGElement>('svg')).slice(0, 6)) {
        const rect = svg.getBoundingClientRect();
        media.push({
          kind: 'svg',
          src: null,
          alt: svg.getAttribute('aria-label') ?? 'Inline SVG graphic',
          width: Math.round(rect.width || 24),
          height: Math.round(rect.height || 24),
          inlineSvg: svg.outerHTML.slice(0, 12_000),
        });
      }
      for (const video of Array.from(el.querySelectorAll<HTMLVideoElement>('video')).slice(0, 3)) {
        const vSrc = resolveAbs(video.currentSrc || video.getAttribute('src'));
        const poster = resolveAbs(video.getAttribute('poster'));
        if (vSrc) addAsset(vSrc, 'media');
        if (poster) addAsset(poster, 'image');
        if (vSrc) {
          media.push({
            kind: 'video',
            src: vSrc,
            alt: 'Embedded video',
            width: Math.round(video.getBoundingClientRect().width || 640),
            height: Math.round(video.getBoundingClientRect().height || 360),
          });
        }
      }

      // Buttons / primary CTAs
      const buttons = Array.from(
        el.querySelectorAll<HTMLElement>(
          'button, a[role="button"], a.btn, a[class*="btn"], a[class*="cta"]',
        ),
      )
        .slice(0, 6)
        .map((b, idx) => {
          const bst = window.getComputedStyle(b);
          const bg = bst.backgroundColor;
          if (idx === 0 && bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
            detectedAccent = bg;
          }
          const href = b instanceof HTMLAnchorElement ? resolveAbs(b.getAttribute('href')) : null;
          const variant: 'primary' | 'secondary' =
            bg && bg !== 'rgba(0, 0, 0, 0)' ? 'primary' : 'secondary';
          return {
            label: (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 48) || 'Action',
            href,
            variant,
            backgroundColor: bg === 'rgba(0, 0, 0, 0)' ? 'transparent' : bg,
            textColor: bst.color || themeText,
            borderRadius: bst.borderRadius || '8px',
            border: bst.border || 'none',
          };
        });

      // Cards heuristic: grid/flex children with >= 2 sibling <article>/card divs
      const cards: ExtractedCardIR[] = [];
      const cardNodes = Array.from(el.querySelectorAll('article, [class*="card"]')).slice(0, 12);
      for (const cardNode of cardNodes) {
        const ch = (cardNode.querySelector('h2, h3, h4')?.textContent ?? '').trim().slice(0, 90);
        const cp = (cardNode.querySelector('p')?.textContent ?? '').trim().slice(0, 240);
        const cImg = cardNode.querySelector<HTMLImageElement>('img');
        const cImgSrc = cImg ? resolveAbs(cImg.currentSrc || cImg.getAttribute('src')) : null;
        if (cImgSrc) addAsset(cImgSrc, 'image');
        if (ch || cp) {
          cards.push({
            heading: ch || 'Section Item',
            body: cp,
            media: cImgSrc
              ? {
                  kind: 'image',
                  src: cImgSrc,
                  alt: cImg?.getAttribute('alt') ?? ch,
                  width: cImg?.naturalWidth || 320,
                  height: cImg?.naturalHeight || 200,
                  objectFit: 'cover',
                }
              : null,
            ctaLabel: null,
            ctaHref: null,
          });
        }
      }

      // Form controls (visual only, never reading user input values)
      const formFields = Array.from(
        el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          'input:not([type="hidden"]), textarea, select',
        ),
      )
        .slice(0, 10)
        .map((field) => {
          const tagName = field.tagName.toLowerCase();
          const id = field.id;
          const labelEl = id
            ? el.querySelector(`label[for="${CSS.escape(id)}"]`)
            : field.closest('label');
          const tag: 'input' | 'textarea' | 'select' =
            tagName === 'textarea' || tagName === 'select' ? tagName : 'input';
          return {
            tag,
            type: field.getAttribute('type') ?? 'text',
            name: field.getAttribute('name') ?? `field-${id || 'item'}`,
            label: (labelEl?.textContent ?? '').trim().slice(0, 64),
            placeholder: (field.getAttribute('placeholder') ?? '').slice(0, 80),
          };
        });

      const isGrid = st.display.includes('grid');
      const isFlex = st.display.includes('flex');
      const gridCols = isGrid
        ? Math.max(
            1,
            st.gridTemplateColumns.split(' ').filter((tok) => tok && tok !== 'none').length,
          )
        : isFlex && st.flexDirection !== 'column' && cards.length >= 2
          ? Math.min(cards.length, 3)
          : 1;

      const hStyle = headingEl ? window.getComputedStyle(headingEl) : null;
      if (hStyle?.fontFamily) {
        fontSet.add(hStyle.fontFamily.split(',')[0]?.replace(/['"]/g, '').trim() || 'system-ui');
      }

      const sectionRole: ExtractedSectionIR['role'] =
        sIdx === 0 && (headingEl?.tagName === 'H1' || el.querySelector('h1') !== null)
          ? 'hero'
          : cards.length >= 2 || gridCols >= 2
            ? 'grid'
            : formFields.length > 0
              ? 'form'
              : 'content';

      const interactiveBlocks = detectInteractiveBlocks(el);

      if (
        heading ||
        paragraphs.length > 0 ||
        cards.length > 0 ||
        media.length > 0 ||
        formFields.length > 0
      ) {
        sections.push({
          id: el.id || `section-${sIdx + 1}`,
          semanticTag,
          role: sectionRole,
          heading: heading || (sectionRole === 'hero' ? document.title : `Section ${sIdx + 1}`),
          subheading,
          paragraphs,
          listItems,
          buttons,
          media,
          cards,
          formFields,
          interactiveBlocks,
          layout: {
            display: isGrid ? 'grid' : isFlex ? 'flex' : 'block',
            direction: st.flexDirection === 'row' ? 'row' : 'column',
            columns: gridCols,
            gap: st.gap && st.gap !== 'normal' ? st.gap : '20px',
            padding: st.padding && st.padding !== '0px' ? st.padding : '32px 24px',
            maxWidth: st.maxWidth && st.maxWidth !== 'none' ? st.maxWidth : '1160px',
            backgroundColor:
              st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)'
                ? st.backgroundColor
                : 'transparent',
            backgroundImage:
              st.backgroundImage && st.backgroundImage !== 'none' ? st.backgroundImage : 'none',
            textColor: st.color || themeText,
            borderRadius: st.borderRadius || '0px',
            boxShadow: st.boxShadow && st.boxShadow !== 'none' ? st.boxShadow : 'none',
            border: st.border && !st.border.startsWith('0px') ? st.border : 'none',
          },
          typography: {
            headingFont: hStyle?.fontFamily || bodyStyle?.fontFamily || 'system-ui, sans-serif',
            bodyFont: bodyStyle?.fontFamily || 'system-ui, sans-serif',
            headingSize: hStyle?.fontSize || (sectionRole === 'hero' ? '40px' : '26px'),
            bodySize: bodyStyle?.fontSize || '16px',
            lineHeight: bodyStyle?.lineHeight || '1.6',
          },
        });
      }
    }

    if (document.querySelectorAll('canvas, webgl-canvas, iframe').length > 0) {
      unsupported.push(
        'Dynamic <canvas>, WebGL/WebGPU scenes, or embedded third-party <iframe> behavior cannot be reconstructed automatically; static structure/fallback metadata recorded instead.',
      );
    }

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const canonicalResolved = resolveAbs(canonicalEl?.getAttribute('href'));
    const descEl = document.querySelector('meta[name="description"]');

    return {
      title: document.title || originUrl.hostname,
      description: descEl?.getAttribute('content')?.slice(0, 260) ?? '',
      ...(canonicalResolved ? { canonicalUrl: canonicalResolved } : {}),
      themeBackground,
      themeText,
      accentColor: detectedAccent,
      fontFamilies: Array.from(fontSet).slice(0, 12),
      cssVariables,
      mediaQueries,
      navLinks,
      footerLinks,
      footerText,
      sections,
      discoveredAssetUrls,
      discoveredLinks,
      unsupportedBehaviors: Array.from(new Set(unsupported)),
      warnings,
    };
  }, targetUrl);

  let desktopScreenshotDataUrl: string | undefined;
  let mobileScreenshotDataUrl: string | undefined;
  if (options?.captureScreenshots) {
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(120);
      const desktopBuf = await page.screenshot({ type: 'png' });
      desktopScreenshotDataUrl = `data:image/png;base64,${desktopBuf.toString('base64')}`;

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(120);
      const mobileBuf = await page.screenshot({ type: 'png' });
      mobileScreenshotDataUrl = `data:image/png;base64,${mobileBuf.toString('base64')}`;

      await page.setViewportSize({ width: 1280, height: 800 });
    } catch {
      // Screenshot capture fallback non-fatal
    }
  }

  // Sanitize inline SVGs outside evaluate cleanly
  const cleanSections: ExtractedSectionIR[] = payload.sections.map((sec) => ({
    ...sec,
    media: sec.media.map((m) =>
      m.inlineSvg ? { ...m, inlineSvg: sanitizeSvgMarkup(m.inlineSvg) } : m,
    ),
  }));

  const normalizedUrl = normalizeCrawlUrl(targetUrl);
  const routePath = routePathFromUrl(normalizedUrl);
  const { slug, componentName } = routePathToSlugAndComponent(routePath);

  return {
    url: targetUrl,
    normalizedUrl,
    routePath,
    pageSlug: slug,
    componentName,
    title: payload.title,
    description: payload.description,
    depth,
    ...(payload.canonicalUrl ? { canonicalUrl: payload.canonicalUrl } : {}),
    themeBackground: payload.themeBackground,
    themeText: payload.themeText,
    accentColor: payload.accentColor,
    fontFamilies: payload.fontFamilies,
    cssVariables: payload.cssVariables,
    mediaQueries: payload.mediaQueries,
    navLinks: payload.navLinks,
    footerLinks: payload.footerLinks,
    footerText: payload.footerText,
    sections: cleanSections,
    assets: payload.discoveredAssetUrls.map((item, idx) => ({
      id: `asset-${slug}-${idx + 1}`,
      sourceUrl: item.url,
      localPath: null,
      category: item.category,
      mimeType: null,
      byteSize: 0,
      ...(typeof item.width === 'number' ? { width: item.width } : {}),
      ...(typeof item.height === 'number' ? { height: item.height } : {}),
      status: 'remote-reference',
    })),
    unsupportedBehaviors: payload.unsupportedBehaviors,
    warnings: payload.warnings,
    ...(desktopScreenshotDataUrl ? { desktopScreenshotDataUrl } : {}),
    ...(mobileScreenshotDataUrl ? { mobileScreenshotDataUrl } : {}),
  };
}
