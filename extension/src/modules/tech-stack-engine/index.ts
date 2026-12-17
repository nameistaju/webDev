import type { TechStackAuditReport, TechStackDetection } from '@wis/shared-types';
import { isExtensionOwnElement } from '../dom-engine/index.js';

export function runTechStackAudit(doc: Document, win: Window): TechStackAuditReport {
  const detections: TechStackDetection[] = [];
  const limitations: string[] = [
    'Detection inspects only observable DOM signatures, script/stylesheet URLs, meta tags, and accessible CSS without invasive probing or server fingerprinting.',
    'Bundled or server-rendered pages that strip framework attributes may legitimately report Unknown for frontend framework.',
  ];

  const scripts = Array.from(doc.querySelectorAll('script[src]')).map(
    (s) => s.getAttribute('src') ?? '',
  );
  const scriptsLower = scripts.map((s) => s.toLowerCase());
  const links = Array.from(doc.querySelectorAll('link[href]')).map(
    (l) => l.getAttribute('href') ?? '',
  );
  const linksLower = links.map((l) => l.toLowerCase());
  const metaGen =
    doc.querySelector('meta[name="generator"]')?.getAttribute('content')?.trim() ?? '';

  // 1. Frameworks (conservative)
  let frameworkDetected = false;

  if (doc.querySelector('#__next') || scriptsLower.some((s) => s.includes('/_next/'))) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-nextjs',
      name: 'Next.js',
      category: 'framework',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: [
        ...(doc.querySelector('#__next') ? ['Found #__next root container'] : []),
        ...(scriptsLower.some((s) => s.includes('/_next/'))
          ? ['Found /_next/ script bundle URL']
          : []),
      ],
    });
  }

  const reactRoot = doc.querySelector('[data-reactroot], #__next, #root');
  const hasReactFiber =
    (doc.body && Object.keys(doc.body).some((k) => k.startsWith('__react'))) ||
    (reactRoot && Object.keys(reactRoot).some((k) => k.startsWith('__react')));
  if (hasReactFiber) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-react',
      name: 'React',
      category: 'framework',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Observed React internal fiber/container DOM property (__react*)'],
    });
  } else if (
    doc.querySelector('[data-reactroot]') ||
    scriptsLower.some((s) => /\breact(?:\.min|\.production|\.development|-dom)?\b/.test(s))
  ) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-react',
      name: 'React',
      category: 'framework',
      confidence: 'probable',
      sourceType: 'script-url',
      evidence: ['Observed data-reactroot attribute or React script filename'],
      caveat: 'Runtime fiber key was not directly exposed in content-script isolated world.',
    });
  }

  if (doc.querySelector('#__nuxt') || scriptsLower.some((s) => s.includes('/_nuxt/'))) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-nuxt',
      name: 'Nuxt',
      category: 'framework',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Found #__nuxt root or /_nuxt/ script path'],
    });
  }

  const vueScopedEl = doc.querySelector('[data-v-app], [data-server-rendered="true"]');
  const hasVueScopedAttr = Array.from(doc.querySelectorAll('*'))
    .slice(0, 200)
    .some(
      (el) =>
        !isExtensionOwnElement(el) &&
        Array.from(el.attributes).some((a) => /^data-v-[a-f0-9]{6,}$/i.test(a.name)),
    );
  if (
    vueScopedEl ||
    hasVueScopedAttr ||
    scriptsLower.some((s) => /\bvue(?:\.runtime|\.global|\.min)?\.js/.test(s))
  ) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-vue',
      name: 'Vue.js',
      category: 'framework',
      confidence: vueScopedEl || hasVueScopedAttr ? 'confirmed' : 'probable',
      sourceType: vueScopedEl || hasVueScopedAttr ? 'dom-signature' : 'script-url',
      evidence: [
        ...(hasVueScopedAttr ? ['Observed Vue scoped CSS attribute (data-v-*)'] : []),
        ...(vueScopedEl ? ['Observed Vue mount attribute (data-v-app)'] : []),
      ],
    });
  }

  const ngEl = doc.querySelector('[ng-version]');
  if (ngEl) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-angular',
      name: `Angular (${ngEl.getAttribute('ng-version') || 'detected'})`,
      category: 'framework',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: [`Found [ng-version="${ngEl.getAttribute('ng-version') ?? ''}"] attribute`],
    });
  }

  const svelteClassHit = Array.from(doc.querySelectorAll('[class]'))
    .slice(0, 200)
    .some(
      (el) =>
        !isExtensionOwnElement(el) &&
        typeof el.className === 'string' &&
        /\bsvelte-[a-z0-9]{5,}\b/.test(el.className),
    );
  if (svelteClassHit) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-svelte',
      name: 'Svelte',
      category: 'framework',
      confidence: 'probable',
      sourceType: 'dom-signature',
      evidence: ['Observed Svelte scoped class hash pattern (svelte-*)'],
    });
  }

  const solidHkEl = doc.querySelector('[data-hk]');
  const hasSolidGlobal = typeof (win as unknown as Record<string, unknown>)._$HY === 'object';
  if (solidHkEl || hasSolidGlobal || scriptsLower.some((s) => /\bsolid(?:-js|-start)?\b/.test(s))) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-solidjs',
      name: 'SolidJS',
      category: 'framework',
      confidence: solidHkEl || hasSolidGlobal ? 'confirmed' : 'probable',
      sourceType: solidHkEl || hasSolidGlobal ? 'dom-signature' : 'script-url',
      evidence: [
        ...(solidHkEl ? ['Observed SolidJS hydration key attributes (data-hk)'] : []),
        ...(hasSolidGlobal ? ['Observed SolidJS hydration runtime (_$HY)'] : []),
        ...(scriptsLower.some((s) => /\bsolid(?:-js|-start)?\b/.test(s))
          ? ['Matched SolidJS script bundle URL']
          : []),
      ],
    });
  }

  const astroIsland = doc.querySelector('astro-island, [data-astro-cid], [data-astro-source-file]');
  if (astroIsland || /\bastro\b/i.test(metaGen)) {
    frameworkDetected = true;
    detections.push({
      id: 'fw-astro',
      name: 'Astro',
      category: 'framework',
      confidence: 'confirmed',
      sourceType: astroIsland ? 'dom-signature' : 'meta-tag',
      evidence: [
        ...(astroIsland ? ['Observed Astro island / scoped cid attribute'] : []),
        ...(/\bastro\b/i.test(metaGen)
          ? [`Matched <meta name="generator" content="${metaGen}">`]
          : []),
      ],
    });
  }

  // 2. Styling Systems (never claim Tailwind from generic flex/grid alone!)
  const rootCs = doc.documentElement ? win.getComputedStyle(doc.documentElement) : null;
  const rootVars = rootCs ? Array.from(rootCs).filter((p) => p.startsWith('--')) : [];
  const hasTwCssVars = rootVars.some((p) => p.startsWith('--tw-'));
  const classSample = Array.from(doc.querySelectorAll('[class]'))
    .filter((el) => !isExtensionOwnElement(el))
    .slice(0, 150)
    .map((el) => (typeof el.className === 'string' ? el.className : ''))
    .join(' ');
  const twSpecificUtilityHits = classSample.match(
    /\b(?:(?:sm|md|lg|xl|2xl|hover|focus|dark):[a-z0-9-/[\]]+|bg-(?:slate|zinc|neutral|stone|violet|indigo|emerald)-\d{2,3}|text-(?:slate|zinc|neutral|violet|indigo)-\d{2,3})\b/g,
  );
  if (hasTwCssVars || (twSpecificUtilityHits && twSpecificUtilityHits.length >= 4)) {
    detections.push({
      id: 'css-tailwind',
      name: 'Tailwind CSS',
      category: 'styling',
      confidence: hasTwCssVars ? 'confirmed' : 'probable',
      sourceType: 'dom-signature',
      evidence: [
        ...(hasTwCssVars ? ['Observed --tw-* CSS custom properties on :root'] : []),
        ...(twSpecificUtilityHits
          ? [
              `Observed Tailwind responsive/palette utility tokens (${twSpecificUtilityHits.slice(0, 4).join(', ')})`,
            ]
          : []),
      ],
    });
  }

  if (
    linksLower.some((l) => l.includes('bootstrap')) ||
    scriptsLower.some((s) => s.includes('bootstrap'))
  ) {
    detections.push({
      id: 'css-bootstrap',
      name: 'Bootstrap',
      category: 'styling',
      confidence: 'confirmed',
      sourceType: 'stylesheet-url',
      evidence: ['Matched Bootstrap stylesheet or script URL'],
    });
  }

  if (rootVars.length > 0) {
    detections.push({
      id: 'css-vars',
      name: 'CSS Custom Properties',
      category: 'styling',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: [`${rootVars.length} custom properties declared on :root`],
    });
  }

  // 3. Animation Libraries
  if (scriptsLower.some((s) => /\bgsap\b|greensock/.test(s))) {
    detections.push({
      id: 'anim-gsap',
      name: 'GSAP (GreenSock)',
      category: 'animation',
      confidence: 'confirmed',
      sourceType: 'script-url',
      evidence: ['Matched GSAP script URL'],
    });
  }
  if (
    doc.querySelector('[data-projection-id]') ||
    scriptsLower.some((s) => s.includes('framer-motion'))
  ) {
    detections.push({
      id: 'anim-framer',
      name: 'Framer Motion',
      category: 'animation',
      confidence: doc.querySelector('[data-projection-id]') ? 'probable' : 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Observed data-projection-id attribute or framer-motion script'],
    });
  }
  if (
    doc.querySelector('lottie-player, dotlottie-player') ||
    scriptsLower.some((s) => s.includes('lottie'))
  ) {
    detections.push({
      id: 'anim-lottie',
      name: 'Lottie',
      category: 'animation',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Observed <lottie-player> element or Lottie script'],
    });
  }

  // 4. Icon Libraries
  if (
    linksLower.some((l) => l.includes('font-awesome') || l.includes('fontawesome')) ||
    doc.querySelector('.fa-solid, .fa-regular, .fa-brands')
  ) {
    detections.push({
      id: 'icons-fa',
      name: 'Font Awesome',
      category: 'icons',
      confidence: linksLower.some((l) => l.includes('font-awesome') || l.includes('fontawesome'))
        ? 'confirmed'
        : 'probable',
      sourceType: 'stylesheet-url',
      evidence: ['Matched Font Awesome stylesheet or .fa-* icon classes'],
    });
  }
  if (doc.querySelector('svg.lucide') || scriptsLower.some((s) => s.includes('lucide'))) {
    detections.push({
      id: 'icons-lucide',
      name: 'Lucide Icons',
      category: 'icons',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Observed svg.lucide elements'],
    });
  }

  // 5. CMS Platforms
  if (
    /wordpress/i.test(metaGen) ||
    linksLower.some((l) => l.includes('/wp-content/') || l.includes('/wp-includes/')) ||
    scriptsLower.some((s) => s.includes('/wp-content/') || s.includes('/wp-includes/'))
  ) {
    detections.push({
      id: 'cms-wordpress',
      name: 'WordPress',
      category: 'cms',
      confidence: 'confirmed',
      sourceType: 'asset-pattern',
      evidence: ['Matched /wp-content/ or WordPress generator meta tag'],
    });
  }
  if (doc.documentElement?.hasAttribute('data-wf-site') || /webflow/i.test(metaGen)) {
    detections.push({
      id: 'cms-webflow',
      name: 'Webflow',
      category: 'cms',
      confidence: 'confirmed',
      sourceType: 'dom-signature',
      evidence: ['Found data-wf-site attribute or Webflow generator meta'],
    });
  }
  if (
    scriptsLower.some((s) => s.includes('cdn.shopify.com')) ||
    linksLower.some((l) => l.includes('cdn.shopify.com'))
  ) {
    detections.push({
      id: 'cms-shopify',
      name: 'Shopify',
      category: 'cms',
      confidence: 'confirmed',
      sourceType: 'asset-pattern',
      evidence: ['Found cdn.shopify.com asset URLs'],
    });
  }
  if (metaGen && !/wordpress|webflow/i.test(metaGen)) {
    detections.push({
      id: 'meta-generator',
      name: metaGen.slice(0, 64),
      category: 'cms',
      confidence: 'confirmed',
      sourceType: 'meta-tag',
      evidence: [`<meta name="generator" content="${metaGen.slice(0, 64)}">`],
    });
  }

  // 6. Analytics & Hosting Clues
  if (
    scriptsLower.some(
      (s) => s.includes('googletagmanager.com') || s.includes('google-analytics.com'),
    )
  ) {
    detections.push({
      id: 'analytics-ga',
      name: 'Google Analytics / GTM',
      category: 'analytics-hosting',
      confidence: 'confirmed',
      sourceType: 'script-url',
      evidence: ['Matched googletagmanager.com or google-analytics.com script URL'],
    });
  }
  if (
    scriptsLower.some(
      (s) => s.includes('/_vercel/insights') || s.includes('/_vercel/speed-insights'),
    )
  ) {
    detections.push({
      id: 'host-vercel',
      name: 'Vercel (Analytics/Hosting Clue)',
      category: 'analytics-hosting',
      confidence: 'probable',
      sourceType: 'script-url',
      evidence: ['Observed /_vercel/* script path'],
    });
  }
  if (scriptsLower.some((s) => s.includes('cloudflareinsights.com'))) {
    detections.push({
      id: 'host-cloudflare',
      name: 'Cloudflare Web Analytics',
      category: 'analytics-hosting',
      confidence: 'confirmed',
      sourceType: 'script-url',
      evidence: ['Matched cloudflareinsights.com beacon script'],
    });
  }

  // 7. 3D / WebGL
  const canvasCount = doc.querySelectorAll('canvas').length;
  if (canvasCount > 0) {
    detections.push({
      id: 'gfx-canvas',
      name: scriptsLower.some((s) => s.includes('three')) ? 'Three.js / Canvas' : 'HTML5 Canvas',
      category: '3d-graphics',
      confidence: scriptsLower.some((s) => s.includes('three')) ? 'probable' : 'confirmed',
      sourceType: 'dom-signature',
      evidence: [`Detected ${canvasCount} <canvas> element(s)`],
    });
  }

  // Explicit Unknown entry if no frontend framework was identifiable
  if (!frameworkDetected) {
    detections.push({
      id: 'fw-unknown',
      name: 'Frontend Framework: Unknown / Static HTML',
      category: 'framework',
      confidence: 'unknown',
      sourceType: 'dom-signature',
      evidence: [
        'No confirmed React, Next.js, Vue, Nuxt, Angular, or Svelte DOM/script signatures detected.',
      ],
      caveat: 'Could be static HTML, server-rendered markup, or a stripped production bundle.',
    });
  }

  return {
    url: win.location?.href || '',
    scannedAt: new Date().toISOString(),
    detections,
    summary: {
      total: detections.length,
      confirmed: detections.filter((d) => d.confidence === 'confirmed').length,
      probable: detections.filter((d) => d.confidence === 'probable').length,
      unknown: detections.filter((d) => d.confidence === 'unknown').length,
    },
    limitations,
  };
}
