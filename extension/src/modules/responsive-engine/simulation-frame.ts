function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function collectSafeStylesMarkup(doc: Document): string {
  const parts: string[] = [];

  for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet"]'))) {
    const href = link.getAttribute('href');
    if (!href) continue;
    try {
      const resolved = new URL(href, doc.baseURI).href;
      parts.push(`<link rel="stylesheet" href="${escapeAttr(resolved)}" />`);
    } catch {
      // Skip malformed stylesheet URL
    }
  }

  for (const styleEl of Array.from(doc.querySelectorAll('style'))) {
    const cssText = styleEl.textContent ?? '';
    if (!cssText.trim()) continue;
    // Escape </style sequences so embedded styles cannot break out of <style>
    const safeCss = cssText.replace(/<\/style/gi, '<\\/style');
    parts.push(`<style>${safeCss}</style>`);
  }

  return parts.join('\n');
}

export function buildStaticSimulationHtml(doc: Document): string {
  const baseHref = escapeAttr(doc.baseURI || doc.location?.href || 'about:blank');
  const stylesMarkup = collectSafeStylesMarkup(doc);

  const clone = doc.body ? (doc.body.cloneNode(true) as HTMLBodyElement) : null;
  if (clone) {
    for (const node of Array.from(
      clone.querySelectorAll('script, noscript, web-inspector-studio-host'),
    )) {
      node.remove();
    }
    // Strip inline event handler attributes for static non-executing preview
    for (const el of Array.from(clone.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }

  const bodyAttrs: string[] = [];
  if (doc.body?.className) {
    bodyAttrs.push(`class="${escapeAttr(doc.body.className)}"`);
  }
  const inlineBodyStyle = doc.body?.getAttribute('style');
  if (inlineBodyStyle) {
    bodyAttrs.push(`style="${escapeAttr(inlineBodyStyle)}"`);
  }

  const bodyOpen = bodyAttrs.length > 0 ? `<body ${bodyAttrs.join(' ')}>` : '<body>';
  const bodyContent = clone ? clone.innerHTML : '';

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<base href="${baseHref}" />`,
    stylesMarkup,
    '<style>html,body{margin:0;}</style>',
    '</head>',
    bodyOpen,
    bodyContent,
    '</body>',
    '</html>',
  ].join('\n');
}
