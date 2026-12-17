const MAX_INLINED_CSS_BYTES = 1_200_000;

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeStyleContent(cssText: string): string {
  return cssText.replace(/<\/style/gi, '<\\/style');
}

function resolveCssUrls(cssText: string, baseHref: string): string {
  return cssText.replace(
    /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi,
    (full, quote: string, rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (
        !trimmed ||
        trimmed.startsWith('data:') ||
        trimmed.startsWith('blob:') ||
        trimmed.startsWith('#') ||
        /^https?:\/\//i.test(trimmed)
      ) {
        return full;
      }
      try {
        const resolved = new URL(trimmed, baseHref).href;
        return `url(${quote || '"'}${resolved}${quote || '"'})`;
      } catch {
        return full;
      }
    },
  );
}

function extractSheetRules(sheet: CSSStyleSheet, fallbackBaseHref: string): string | null {
  try {
    const rules = sheet.cssRules;
    if (!rules || rules.length === 0) return null;
    const sheetBase = sheet.href || fallbackBaseHref;
    const raw = Array.from(rules)
      .map((rule) => rule.cssText)
      .join('\n');
    return resolveCssUrls(raw, sheetBase);
  } catch {
    return null;
  }
}

function collectSafeStylesMarkup(doc: Document, baseHref: string): string {
  const parts: string[] = [];
  const inlinedLinkHrefs = new Set<string>();
  const inlinedStyleNodes = new Set<Node>();
  let totalInlinedBytes = 0;

  const pushInlineStyle = (cssText: string): boolean => {
    if (totalInlinedBytes + cssText.length > MAX_INLINED_CSS_BYTES) return false;
    totalInlinedBytes += cssText.length;
    parts.push(`<style>${escapeStyleContent(cssText)}</style>`);
    return true;
  };

  // 1. Inline accessible CSSOM rules from document.styleSheets (captures CSS-in-JS, Vite, and avoids CSP/CORS link failures)
  if (doc.styleSheets) {
    for (const sheet of Array.from(doc.styleSheets)) {
      const owner = sheet.ownerNode;
      if (
        owner instanceof Element &&
        (owner.closest('#wis-shadow-host, [data-wis-ui="true"], web-inspector-studio-host') !==
          null ||
          owner.hasAttribute('data-wis-ui'))
      ) {
        continue;
      }

      const cssText = extractSheetRules(sheet, baseHref);
      if (cssText && cssText.trim().length > 0 && pushInlineStyle(cssText)) {
        if (sheet.href) inlinedLinkHrefs.add(sheet.href);
        if (owner) inlinedStyleNodes.add(owner);
      } else if (sheet.href) {
        try {
          const resolved = new URL(sheet.href, baseHref).href;
          if (!inlinedLinkHrefs.has(resolved)) {
            parts.push(`<link rel="stylesheet" href="${escapeAttr(resolved)}" />`);
            inlinedLinkHrefs.add(resolved);
          }
        } catch {
          // Skip malformed stylesheet URL
        }
      }
    }
  }

  // 2. Inline adoptedStyleSheets (used by modern frameworks & Constructable Stylesheets)
  const adopted = (doc as Document & { adoptedStyleSheets?: readonly CSSStyleSheet[] })
    .adoptedStyleSheets;
  if (adopted && adopted.length > 0) {
    for (const sheet of adopted) {
      const cssText = extractSheetRules(sheet, baseHref);
      if (cssText && cssText.trim().length > 0) {
        pushInlineStyle(cssText);
      }
    }
  }

  // 3. Fallback for <link rel="stylesheet"> not yet covered (e.g. JSDOM or cross-origin sheets)
  for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet"]'))) {
    const href = link.getAttribute('href');
    if (!href) continue;
    try {
      const resolved = new URL(href, baseHref).href;
      if (inlinedLinkHrefs.has(resolved)) continue;
      parts.push(`<link rel="stylesheet" href="${escapeAttr(resolved)}" />`);
      inlinedLinkHrefs.add(resolved);
    } catch {
      // Skip malformed stylesheet URL
    }
  }

  // 4. Fallback for inline <style> elements not already captured via CSSOM
  for (const styleEl of Array.from(doc.querySelectorAll('style'))) {
    if (inlinedStyleNodes.has(styleEl)) continue;
    if (styleEl.closest('#wis-shadow-host, [data-wis-ui="true"], web-inspector-studio-host')) {
      continue;
    }
    const cssText = styleEl.textContent ?? '';
    if (!cssText.trim()) continue;
    pushInlineStyle(resolveCssUrls(cssText, baseHref));
  }

  return parts.join('\n');
}

function collectSafeElementAttrs(el: Element | null, extraDefaultLang?: string): string {
  if (!el) return extraDefaultLang ? `lang="${escapeAttr(extraDefaultLang)}"` : '';
  const attrs: string[] = [];
  let hasLang = false;
  for (const attr of Array.from(el.attributes)) {
    const nameLower = attr.name.toLowerCase();
    if (nameLower.startsWith('on')) continue;
    if (nameLower === 'lang') hasLang = true;
    if (
      nameLower === 'lang' ||
      nameLower === 'dir' ||
      nameLower === 'class' ||
      nameLower === 'style' ||
      nameLower === 'id' ||
      nameLower.startsWith('data-')
    ) {
      attrs.push(`${attr.name}="${escapeAttr(attr.value)}"`);
    }
  }
  if (!hasLang && extraDefaultLang) {
    attrs.unshift(`lang="${escapeAttr(extraDefaultLang)}"`);
  }
  return attrs.join(' ');
}

function buildComputedBaseFallbackStyle(doc: Document): string {
  const win = doc.defaultView;
  if (!win) return '<style>html,body{margin:0;}</style>';

  const rules: string[] = [
    'html,body{margin:0;min-height:100%;scrollbar-width:thin;scrollbar-color:rgba(161,161,170,0.35) transparent;}',
    '::-webkit-scrollbar{width:4px;height:4px;}::-webkit-scrollbar-track{background:transparent;}::-webkit-scrollbar-thumb{background:rgba(161,161,170,0.35);border-radius:999px;}',
  ];
  try {
    const htmlCs = doc.documentElement ? win.getComputedStyle(doc.documentElement) : null;
    const bodyCs = doc.body ? win.getComputedStyle(doc.body) : null;

    const htmlBg = htmlCs?.backgroundColor;
    const bodyBg = bodyCs?.backgroundColor;
    const effectiveBg =
      bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent'
        ? bodyBg
        : htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)' && htmlBg !== 'transparent'
          ? htmlBg
          : '';
    const effectiveColor = bodyCs?.color || htmlCs?.color || '';
    const effectiveFont = bodyCs?.fontFamily || htmlCs?.fontFamily || '';
    const colorScheme = htmlCs?.colorScheme || bodyCs?.colorScheme || '';

    const htmlDecls: string[] = [];
    if (colorScheme && colorScheme !== 'normal') htmlDecls.push(`color-scheme:${colorScheme};`);
    if (effectiveBg) htmlDecls.push(`background-color:${effectiveBg};`);
    if (htmlDecls.length > 0) rules.push(`html{${htmlDecls.join('')}}`);

    const bodyDecls: string[] = [];
    if (effectiveBg) bodyDecls.push(`background-color:${effectiveBg};`);
    if (effectiveColor) bodyDecls.push(`color:${effectiveColor};`);
    if (effectiveFont) bodyDecls.push(`font-family:${effectiveFont};`);
    if (bodyDecls.length > 0) rules.push(`body{${bodyDecls.join('')}}`);
  } catch {
    // ignore computed style access errors
  }

  return `<style>${escapeStyleContent(rules.join('\n'))}</style>`;
}

export function buildStaticSimulationHtml(doc: Document): string {
  const rawBaseHref = doc.baseURI || doc.location?.href || 'about:blank';
  const baseHref = escapeAttr(rawBaseHref);
  const stylesMarkup = collectSafeStylesMarkup(doc, rawBaseHref);
  const fallbackBaseStyle = buildComputedBaseFallbackStyle(doc);

  const clone = doc.body ? (doc.body.cloneNode(true) as HTMLBodyElement) : null;
  if (clone) {
    for (const node of Array.from(
      clone.querySelectorAll(
        'script, noscript, web-inspector-studio-host, #wis-shadow-host, [data-wis-host="true"], [data-wis-ui="true"]',
      ),
    )) {
      node.remove();
    }

    for (const el of Array.from(clone.querySelectorAll('*'))) {
      // Strip inline event handler attributes for static non-executing preview
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      }

      // Eager-load & resolve relative image/source URLs so assets appear immediately
      const tag = el.tagName.toLowerCase();
      if (tag === 'img' || tag === 'source') {
        if (el.getAttribute('loading') === 'lazy') {
          el.removeAttribute('loading');
        }
        const src = el.getAttribute('src');
        if (
          src &&
          !src.startsWith('data:') &&
          !src.startsWith('blob:') &&
          !/^https?:\/\//i.test(src)
        ) {
          try {
            el.setAttribute('src', new URL(src, rawBaseHref).href);
          } catch {
            // keep original src
          }
        }
      }
    }
  }

  const htmlAttrs = collectSafeElementAttrs(doc.documentElement, 'en');
  const bodyAttrs = collectSafeElementAttrs(doc.body);
  const htmlOpen = htmlAttrs ? `<html ${htmlAttrs}>` : '<html lang="en">';
  const bodyOpen = bodyAttrs ? `<body ${bodyAttrs}>` : '<body>';
  const bodyContent = clone ? clone.innerHTML : '';

  return [
    '<!doctype html>',
    htmlOpen,
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<base href="${baseHref}" />`,
    fallbackBaseStyle,
    stylesMarkup,
    '</head>',
    bodyOpen,
    bodyContent,
    '</body>',
    '</html>',
  ].join('\n');
}
