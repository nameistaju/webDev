import type {
  CloneOutputTarget,
  CloneReport,
  CloneScope,
  ClonedAssetItem,
  ExtractedPageIR,
  GeneratedProjectFileEntry,
  VisualFidelityReport,
} from '@wis/shared-types';

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeCssValue(raw: string, fallback: string): string {
  const clean = raw.replace(/[;{}<>]/g, '').trim();
  if (!clean || /url\s*\(\s*['"]?\s*(javascript|data:text\/html)/i.test(clean)) {
    return fallback;
  }
  return clean.slice(0, 220);
}

function makeFileEntry(
  relativePath: string,
  language: GeneratedProjectFileEntry['language'],
  content: string,
): GeneratedProjectFileEntry {
  return {
    relativePath,
    language,
    byteSize: new TextEncoder().encode(content).byteLength,
    content,
  };
}

function rewriteCssUrlReferences(
  cssValue: string,
  urlToLocalPath: ReadonlyMap<string, string>,
): string {
  if (!cssValue || cssValue === 'none') return cssValue;
  return cssValue.replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (_full, _q: string, urlStr: string) => {
      const mapped = urlToLocalPath.get(urlStr);
      if (mapped) {
        return `url("${mapped}")`;
      }
      return `url("${urlStr}")`;
    },
  );
}

function rewritePageAssetsToLocal(
  page: ExtractedPageIR,
  urlToLocalPath: ReadonlyMap<string, string>,
): ExtractedPageIR {
  const mapUrl = (src: string | null): string | null => {
    if (!src) return null;
    return urlToLocalPath.get(src) ?? src;
  };

  return {
    ...page,
    sections: page.sections.map((sec) => ({
      ...sec,
      layout: {
        ...sec.layout,
        backgroundImage: rewriteCssUrlReferences(sec.layout.backgroundImage, urlToLocalPath),
      },
      media: sec.media.map((m) => ({
        ...m,
        src: mapUrl(m.src),
      })),
      cards: sec.cards.map((c) => ({
        ...c,
        media: c.media ? { ...c.media, src: mapUrl(c.media.src) } : null,
      })),
    })),
  };
}

export function generateReactViteProject(options: {
  readonly projectName: string;
  readonly inputUrl: string;
  readonly finalUrl: string;
  readonly mode: 'companion' | 'extension-fallback';
  readonly scope: CloneScope;
  readonly outputTarget: CloneOutputTarget;
  readonly pages: readonly ExtractedPageIR[];
  readonly assets: readonly ClonedAssetItem[];
  readonly urlToLocalPath: ReadonlyMap<string, string>;
  readonly fidelity: VisualFidelityReport;
  readonly reconstructedInteractions: readonly string[];
  readonly unsupportedBehaviors: readonly string[];
  readonly limitations: readonly string[];
  readonly spacingScaleBoost?: number;
  readonly pagesAttempted?: number;
  readonly pagesFailed?: number;
}): {
  readonly files: readonly GeneratedProjectFileEntry[];
  readonly report: CloneReport;
  readonly standalonePreviewHtml: string;
} {
  const safePages =
    options.pages.length > 0
      ? options.pages.map((p) => rewritePageAssetsToLocal(p, options.urlToLocalPath))
      : [];

  const primary = safePages[0];
  const themeBg = sanitizeCssValue(primary?.themeBackground ?? '#0f172a', '#0f172a');
  const themeText = sanitizeCssValue(primary?.themeText ?? '#f8fafc', '#f8fafc');
  const accent = sanitizeCssValue(primary?.accentColor ?? '#7c3aed', '#7c3aed');
  const primaryFont = sanitizeCssValue(
    primary?.fontFamilies[0] ?? 'system-ui, -apple-system, sans-serif',
    'system-ui, -apple-system, sans-serif',
  );
  const spacingScale = options.spacingScaleBoost ?? 1;

  const pkgJson = JSON.stringify(
    {
      name:
        options.projectName
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'cloned-website',
      version: '0.1.0',
      private: true,
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'tsc && vite build',
        preview: 'vite preview',
      },
      dependencies: {
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
      devDependencies: {
        '@types/react': '^19.0.0',
        '@types/react-dom': '^19.0.0',
        '@vitejs/plugin-react': '^4.3.4',
        typescript: '^5.6.3',
        vite: '^6.0.0',
      },
    },
    null,
    2,
  );

  const tsconfigJson = JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        useDefineForClassFields: true,
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        skipLibCheck: true,
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        isolatedModules: true,
        moduleDetection: 'force',
        noEmit: true,
        jsx: 'react-jsx',
        strict: true,
        noUncheckedIndexedAccess: true,
      },
      include: ['src'],
    },
    null,
    2,
  );

  const viteConfigTs = `import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  esbuild: {
    jsx: 'automatic',
  },
});
`;

  const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(primary?.title ?? 'Reconstructed Website')}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

  const customVarDecls = (primary?.cssVariables ?? [])
    .slice(0, 32)
    .map((v) => {
      const safeName = v.name.replace(/[^a-zA-Z0-9-_]/g, '');
      const safeVal = sanitizeCssValue(v.value, 'initial');
      return safeName.startsWith('--') ? `  ${safeName}: ${safeVal};` : '';
    })
    .filter(Boolean)
    .join('\n');

  const tokensCss = `:root {
  --wis-bg: ${themeBg};
  --wis-text: ${themeText};
  --wis-accent: ${accent};
  --wis-font-body: ${primaryFont}, system-ui, -apple-system, sans-serif;
  --wis-space-scale: ${spacingScale};
${customVarDecls}
}
`;

  const globalCss = `*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  padding: 0;
  background: var(--wis-bg);
  color: var(--wis-text);
  font-family: var(--wis-font-body);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}

img,
svg,
video {
  max-width: 100%;
  height: auto;
}

a {
  color: inherit;
  text-decoration: none;
}

.wis-site-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.wis-main-content {
  flex: 1;
}

.wis-container {
  width: 100%;
  max-width: 1180px;
  margin-inline: auto;
  padding-inline: 24px;
}

@media (max-width: 768px) {
  .wis-container {
    padding-inline: 16px;
  }
}
`;

  const sectionsCss = `.wis-header {
  position: sticky;
  top: 0;
  z-index: 30;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
  backdrop-filter: blur(8px);
  background: color-mix(in srgb, var(--wis-bg) 92%, transparent);
}

.wis-header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 64px;
}

.wis-brand {
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: -0.02em;
}

.wis-nav-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.wis-nav-link {
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 0.9rem;
  opacity: 0.88;
}

.wis-nav-link[data-active='true'],
.wis-nav-link:hover {
  opacity: 1;
  background: color-mix(in srgb, var(--wis-accent) 22%, transparent);
}

.wis-nav-toggle {
  display: none;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: transparent;
  color: inherit;
  border-radius: 6px;
  padding: 6px 10px;
  cursor: pointer;
}

.wis-section {
  padding-block: calc(40px * var(--wis-space-scale));
}

.wis-section-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 20px;
  margin-top: 24px;
}

.wis-card {
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 12px;
  padding: 20px;
  background: rgba(255, 255, 255, 0.03);
}

.wis-btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 20px;
}

.wis-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 10px 18px;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
}

.wis-media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px;
  margin-top: 20px;
}

.wis-form {
  display: grid;
  gap: 12px;
  max-width: 480px;
  margin-top: 16px;
}

.wis-form-input {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(15, 23, 42, 0.35);
  color: inherit;
}

.wis-interactive-box {
  margin-top: 18px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 10px;
  padding: 12px;
}

.wis-footer {
  border-top: 1px solid rgba(148, 163, 184, 0.2);
  padding-block: 28px;
  font-size: 0.85rem;
  opacity: 0.82;
}

@media (max-width: 768px) {
  .wis-nav-toggle {
    display: inline-flex;
  }
  .wis-nav-list[data-open='false'] {
    display: none;
  }
  .wis-nav-list[data-open='true'] {
    width: 100%;
    flex-direction: column;
    align-items: flex-start;
    padding-bottom: 12px;
  }
}
`;

  const files: GeneratedProjectFileEntry[] = [
    makeFileEntry('package.json', 'json', pkgJson),
    makeFileEntry('tsconfig.json', 'json', tsconfigJson),
    makeFileEntry('vite.config.ts', 'ts', viteConfigTs),
    makeFileEntry('index.html', 'html', indexHtml),
    makeFileEntry('src/styles/tokens.css', 'css', tokensCss),
    makeFileEntry('src/styles/global.css', 'css', globalCss),
    makeFileEntry('src/styles/sections.css', 'css', sectionsCss),
  ];

  // Site manifest + per-page typed data modules
  const pageImports: string[] = [];
  const routeCases: string[] = [];
  const manifestPages = safePages.map((p) => ({
    routePath: p.routePath,
    pageSlug: p.pageSlug,
    componentName: p.componentName,
    title: p.title,
    url: p.url,
  }));

  for (const page of safePages) {
    const dataJson = JSON.stringify(page, null, 2);
    files.push(
      makeFileEntry(
        `src/data/pages/${page.pageSlug}.ts`,
        'ts',
        `import type { SitePageData } from '../types';\n\nexport const pageData: SitePageData = ${dataJson};\n`,
      ),
    );

    files.push(
      makeFileEntry(
        `src/pages/${page.componentName}.tsx`,
        'tsx',
        `import { pageData } from '../data/pages/${page.pageSlug}';
import { SectionRenderer } from '../components/SectionRenderer';

interface PageProps {
  readonly onNavigate: (route: string) => void;
}

export function ${page.componentName}({ onNavigate }: PageProps) {
  return (
    <div className="wis-page" data-route={pageData.routePath}>
      {pageData.sections.map((section) => (
        <SectionRenderer key={section.id} section={section} onNavigate={onNavigate} />
      ))}
    </div>
  );
}
`,
      ),
    );

    pageImports.push(`import { ${page.componentName} } from './pages/${page.componentName}';`);
    routeCases.push(
      `case ${JSON.stringify(page.routePath)}: return <${page.componentName} onNavigate={handleNavigate} />;`,
    );
  }

  const dataTypesTs = `export interface NavLinkItem {
  readonly label: string;
  readonly href: string;
  readonly targetRoute: string | null;
  readonly isExternal: boolean;
}

export interface SitePageData {
  readonly url: string;
  readonly normalizedUrl: string;
  readonly routePath: string;
  readonly pageSlug: string;
  readonly componentName: string;
  readonly title: string;
  readonly description: string;
  readonly navLinks: readonly NavLinkItem[];
  readonly footerLinks: readonly NavLinkItem[];
  readonly footerText: string;
  readonly sections: readonly SectionData[];
}

export interface SectionData {
  readonly id: string;
  readonly semanticTag: string;
  readonly role: string;
  readonly heading: string;
  readonly subheading: string;
  readonly paragraphs: readonly string[];
  readonly listItems: readonly string[];
  readonly buttons: readonly {
    readonly label: string;
    readonly href: string | null;
    readonly variant: string;
    readonly backgroundColor: string;
    readonly textColor: string;
    readonly borderRadius: string;
    readonly border: string;
  }[];
  readonly media: readonly {
    readonly kind: 'image' | 'svg' | 'video';
    readonly src: string | null;
    readonly alt: string;
    readonly width: number;
    readonly height: number;
    readonly inlineSvg?: string;
    readonly objectFit?: string;
  }[];
  readonly cards: readonly {
    readonly heading: string;
    readonly body: string;
    readonly media: {
      readonly src: string | null;
      readonly alt: string;
      readonly width: number;
      readonly height: number;
    } | null;
  }[];
  readonly formFields: readonly {
    readonly tag: 'input' | 'textarea' | 'select' | 'button';
    readonly type: string;
    readonly name: string;
    readonly label: string;
    readonly placeholder: string;
  }[];
  readonly interactiveBlocks: readonly {
    readonly kind: string;
    readonly label: string;
    readonly items: readonly { readonly title: string; readonly content: string }[];
    readonly reconstructed: boolean;
    readonly note?: string;
  }[];
  readonly layout: {
    readonly display: string;
    readonly columns: number;
    readonly gap: string;
    readonly padding: string;
    readonly maxWidth: string;
    readonly backgroundColor: string;
    readonly backgroundImage: string;
    readonly textColor: string;
    readonly borderRadius: string;
    readonly boxShadow: string;
    readonly border: string;
  };
  readonly typography: {
    readonly headingFont: string;
    readonly bodyFont: string;
    readonly headingSize: string;
    readonly bodySize: string;
    readonly lineHeight: string;
  };
}
`;

  const siteManifestTs = `export const SITE_MANIFEST = ${JSON.stringify(
    {
      title: primary?.title ?? 'Reconstructed Website',
      sourceUrl: options.finalUrl,
      navLinks: primary?.navLinks ?? [],
      footerLinks: primary?.footerLinks ?? [],
      footerText: primary?.footerText ?? '',
      pages: manifestPages,
    },
    null,
    2,
  )} as const;\n`;

  const siteHeaderTsx = `import { useState } from 'react';
import { SITE_MANIFEST } from '../data/siteManifest';

interface SiteHeaderProps {
  readonly activeRoute: string;
  readonly onNavigate: (route: string) => void;
}

export function SiteHeader({ activeRoute, onNavigate }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="wis-header">
      <div className="wis-container wis-header-inner">
        <a
          href="#/"
          className="wis-brand"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
            setMenuOpen(false);
          }}
        >
          {SITE_MANIFEST.title}
        </a>

        <button
          type="button"
          className="wis-nav-toggle"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          Menu
        </button>

        <nav aria-label="Primary navigation">
          <ul className="wis-nav-list" data-open={menuOpen ? 'true' : 'false'}>
            {SITE_MANIFEST.pages.map((p) => (
              <li key={p.routePath}>
                <a
                  href={\`#\${p.routePath}\`}
                  className="wis-nav-link"
                  data-active={activeRoute === p.routePath ? 'true' : 'false'}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(p.routePath);
                    setMenuOpen(false);
                  }}
                >
                  {p.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
`;

  const siteFooterTsx = `import { SITE_MANIFEST } from '../data/siteManifest';

interface SiteFooterProps {
  readonly onNavigate: (route: string) => void;
}

export function SiteFooter({ onNavigate }: SiteFooterProps) {
  return (
    <footer className="wis-footer">
      <div className="wis-container">
        <div>{SITE_MANIFEST.footerText || \`Reconstructed static approximation of \${SITE_MANIFEST.sourceUrl}\`}</div>
        {SITE_MANIFEST.footerLinks.length > 0 && (
          <ul className="wis-nav-list" style={{ marginTop: '10px' }}>
            {SITE_MANIFEST.footerLinks.map((link) => (
              <li key={link.href}>
                {link.targetRoute ? (
                  <a
                    href={\`#\${link.targetRoute}\`}
                    className="wis-nav-link"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(link.targetRoute!);
                    }}
                  >
                    {link.label}
                  </a>
                ) : (
                  <a href={link.href} target="_blank" rel="noreferrer" className="wis-nav-link">
                    {link.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </footer>
  );
}
`;

  const sectionRendererTsx = `import { useState } from 'react';
import type { SectionData } from '../data/types';

interface SectionRendererProps {
  readonly section: SectionData;
  readonly onNavigate: (route: string) => void;
}

export function SectionRenderer({ section, onNavigate }: SectionRendererProps) {
  const [activeTab, setActiveTab] = useState(0);
  const [openAccordion, setOpenAccordion] = useState<number | null>(0);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  return (
    <section
      id={section.id}
      className="wis-section"
      style={{
        backgroundColor: section.layout.backgroundColor,
        backgroundImage: section.layout.backgroundImage,
        color: section.layout.textColor,
        borderRadius: section.layout.borderRadius,
        border: section.layout.border,
      }}
    >
      <div className="wis-container" style={{ maxWidth: section.layout.maxWidth }}>
        {section.heading && (
          <h2 style={{ fontSize: section.typography.headingSize, margin: '0 0 10px' }}>
            {section.heading}
          </h2>
        )}
        {section.subheading && <p style={{ opacity: 0.85, margin: '0 0 12px' }}>{section.subheading}</p>}

        {section.paragraphs.map((text, idx) => (
          <p key={idx} style={{ fontSize: section.typography.bodySize, margin: '0 0 10px' }}>
            {text}
          </p>
        ))}

        {section.listItems.length > 0 && (
          <ul>
            {section.listItems.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        )}

        {section.buttons.length > 0 && (
          <div className="wis-btn-row">
            {section.buttons.map((btn, idx) => (
              <button
                key={idx}
                type="button"
                className="wis-btn"
                style={{
                  backgroundColor: btn.backgroundColor,
                  color: btn.textColor,
                  borderRadius: btn.borderRadius,
                  border: btn.border,
                }}
                onClick={() => {
                  if (btn.href && btn.href.startsWith('#/')) {
                    onNavigate(btn.href.slice(1));
                  }
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}

        {section.cards.length > 0 && (
          <div className="wis-section-card-grid">
            {section.cards.map((card, idx) => (
              <article key={idx} className="wis-card">
                {card.media?.src && (
                  <img
                    src={card.media.src}
                    alt={card.media.alt}
                    width={card.media.width}
                    height={card.media.height}
                    style={{ borderRadius: '8px', marginBottom: '12px' }}
                  />
                )}
                <h3 style={{ margin: '0 0 6px' }}>{card.heading}</h3>
                {card.body && <p style={{ margin: 0, opacity: 0.85 }}>{card.body}</p>}
              </article>
            ))}
          </div>
        )}

        {section.media.length > 0 && (
          <div className="wis-media-grid">
            {section.media.map((item, idx) =>
              item.kind === 'image' && item.src ? (
                <img
                  key={idx}
                  src={item.src}
                  alt={item.alt}
                  width={item.width || undefined}
                  height={item.height || undefined}
                  style={{ objectFit: (item.objectFit as 'cover' | 'contain') || 'cover', borderRadius: '8px' }}
                />
              ) : item.kind === 'svg' && item.inlineSvg ? (
                <div
                  key={idx}
                  aria-label={item.alt}
                  dangerouslySetInnerHTML={{ __html: item.inlineSvg }}
                />
              ) : null,
            )}
          </div>
        )}

        {section.formFields.length > 0 && (
          <form
            className="wis-form"
            onSubmit={(e) => {
              e.preventDefault();
              setFormNotice('Static form preview only — backend submission was not reconstructed.');
            }}
          >
            {section.formFields.map((field, idx) => (
              <label key={idx}>
                {field.label && <div style={{ fontSize: '0.85rem', marginBottom: '4px' }}>{field.label}</div>}
                {field.tag === 'textarea' ? (
                  <textarea className="wis-form-input" placeholder={field.placeholder} rows={3} />
                ) : (
                  <input className="wis-form-input" type={field.type} placeholder={field.placeholder} />
                )}
              </label>
            ))}
            <button type="submit" className="wis-btn">
              Submit Preview (Static)
            </button>
            {formNotice && <div style={{ fontSize: '0.8rem', opacity: 0.8 }}>{formNotice}</div>}
          </form>
        )}

        {section.interactiveBlocks.map((block, bIdx) => (
          <div key={bIdx} className="wis-interactive-box">
            <strong>{block.label}</strong>
            {block.kind === 'tabs' && block.items.length > 0 && (
              <div style={{ marginTop: '8px' }}>
                <div className="wis-btn-row" style={{ marginTop: 0 }}>
                  {block.items.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="wis-btn"
                      onClick={() => setActiveTab(idx)}
                    >
                      {item.title}
                    </button>
                  ))}
                </div>
                <p style={{ marginTop: '10px' }}>{block.items[activeTab]?.content}</p>
              </div>
            )}
            {block.kind === 'accordion' && block.items.length > 0 && (
              <div style={{ marginTop: '8px', display: 'grid', gap: '8px' }}>
                {block.items.map((item, idx) => (
                  <div key={idx}>
                    <button
                      type="button"
                      className="wis-btn"
                      onClick={() => setOpenAccordion((prev) => (prev === idx ? null : idx))}
                    >
                      {item.title}
                    </button>
                    {openAccordion === idx && <p style={{ marginTop: '6px' }}>{item.content}</p>}
                  </div>
                ))}
              </div>
            )}
            {block.note && <div style={{ fontSize: '0.8rem', opacity: 0.78 }}>{block.note}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}
`;

  const fallbackPageComponent = primary?.componentName ?? 'EmptyFallback';
  const appTsx = `import { useEffect, useState } from 'react';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
${pageImports.join('\n')}

function readRouteFromHash(): string {
  const raw = window.location.hash.replace(/^#/, '');
  return raw || '/';
}

export function App() {
  const [route, setRoute] = useState<string>(() => readRouteFromHash());

  useEffect(() => {
    const onHashChange = () => setRoute(readRouteFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleNavigate = (nextRoute: string) => {
    const clean = nextRoute.startsWith('/') ? nextRoute : \`/\${nextRoute}\`;
    window.location.hash = clean;
    setRoute(clean);
  };

  const renderPage = () => {
    switch (route) {
      ${routeCases.join('\n      ')}
      default:
        return ${primary ? `<${fallbackPageComponent} onNavigate={handleNavigate} />` : '<div className="wis-container">No pages captured.</div>'};
    }
  };

  return (
    <div className="wis-site-shell">
      <SiteHeader activeRoute={route} onNavigate={handleNavigate} />
      <main className="wis-main-content">{renderPage()}</main>
      <SiteFooter onNavigate={handleNavigate} />
    </div>
  );
}

export default App;
`;

  const mainTsx = `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/sections.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`;

  const readmeMd = `# Reconstructed Website Project (${escapeHtml(primary?.title ?? options.projectName)})

Generated by **Web Inspector Studio**.

> **IMPORTANT NOTICE:** This generated project is a structural and visual approximation of \`${options.finalUrl}\`. It does not recover original proprietary source code, server-side APIs, authentication, or protected assets. Ensure you have proper permission before reusing any extracted content or assets.

## Local Development

\`\`\`bash
npm install
npm run dev
\`\`\`

## Production Build

\`\`\`bash
npm run build
npm run preview
\`\`\`
`;

  const downloadedCount = options.assets.filter((a) => a.status === 'downloaded').length;
  const blockedOrFailedCount = options.assets.filter(
    (a) => a.status === 'blocked' || a.status === 'failed',
  ).length;

  const pagesFailed = options.pagesFailed ?? 0;
  const pagesAttempted = Math.max(
    safePages.length + pagesFailed,
    options.pagesAttempted ?? safePages.length + options.fidelity.missingSections.length,
  );

  const report: CloneReport = {
    generatedAt: new Date().toISOString(),
    inputUrl: options.inputUrl,
    finalUrl: options.finalUrl,
    mode: options.mode,
    outputTarget: options.outputTarget,
    scope: options.scope,
    legalNotice:
      'Ensure you hold rights or permission to reproduce and reuse extracted website structure, text, and assets.',
    pagesAttempted,
    pagesSucceeded: safePages.length,
    pagesFailed,
    assetsDownloaded: downloadedCount,
    assetsBlockedOrFailed: blockedOrFailedCount,
    reconstructedInteractions: options.reconstructedInteractions,
    unsupportedBehaviors: options.unsupportedBehaviors,
    limitations: options.limitations,
    fidelity: options.fidelity,
  };

  files.push(
    makeFileEntry('src/data/types.ts', 'ts', dataTypesTs),
    makeFileEntry('src/data/siteManifest.ts', 'ts', siteManifestTs),
    makeFileEntry('src/components/SiteHeader.tsx', 'tsx', siteHeaderTsx),
    makeFileEntry('src/components/SiteFooter.tsx', 'tsx', siteFooterTsx),
    makeFileEntry('src/components/SectionRenderer.tsx', 'tsx', sectionRendererTsx),
    makeFileEntry('src/App.tsx', 'tsx', appTsx),
    makeFileEntry('src/main.tsx', 'tsx', mainTsx),
    makeFileEntry('README.md', 'md', readmeMd),
    makeFileEntry('clone-report.json', 'json', JSON.stringify(report, null, 2)),
  );

  const navHtml = (primary?.navLinks ?? [])
    .slice(0, 8)
    .map(
      (link) =>
        `        <a href="${escapeHtml(link.href)}" style="color:inherit;text-decoration:none;font-size:0.9rem;opacity:0.88;">${escapeHtml(link.label)}</a>`,
    )
    .join('\n');

  const previewSectionsHtml = (primary?.sections ?? [])
    .map((sec) => {
      const bgImg = sanitizeCssValue(sec.layout.backgroundImage, 'none');
      const mediaHtml = sec.media
        .slice(0, 6)
        .map((m) => {
          if (m.kind === 'svg' && m.inlineSvg) {
            return `          <div>${m.inlineSvg}</div>`;
          }
          if (m.kind === 'image' && m.src) {
            return `          <img src="${escapeHtml(m.src)}" alt="${escapeHtml(m.alt)}" style="max-width:100%;border-radius:8px;" />`;
          }
          return '';
        })
        .filter(Boolean)
        .join('\n');
      const buttonsHtml = sec.buttons
        .slice(0, 4)
        .map((b) =>
          b.href
            ? `          <a href="${escapeHtml(b.href)}" class="wis-btn" style="background:${escapeHtml(b.backgroundColor)};color:${escapeHtml(b.textColor)};border-radius:${escapeHtml(b.borderRadius)};border:${escapeHtml(b.border)};text-decoration:none;">${escapeHtml(b.label)}</a>`
            : `          <button type="button" class="wis-btn" style="background:${escapeHtml(b.backgroundColor)};color:${escapeHtml(b.textColor)};border-radius:${escapeHtml(b.borderRadius)};border:${escapeHtml(b.border)};">${escapeHtml(b.label)}</button>`,
        )
        .join('\n');
      return `      <section class="wis-section" style="background:${escapeHtml(sec.layout.backgroundColor)};background-image:${bgImg};color:${escapeHtml(sec.layout.textColor)};padding:${escapeHtml(sec.layout.padding)};">
        <div class="wis-container" style="max-width:${escapeHtml(sec.layout.maxWidth)};">
${sec.heading ? `          <h2 style="font-size:${escapeHtml(sec.typography.headingSize)};margin:0 0 10px;">${escapeHtml(sec.heading)}</h2>` : ''}
${sec.subheading ? `          <p style="opacity:0.85;margin:0 0 12px;">${escapeHtml(sec.subheading)}</p>` : ''}
${sec.paragraphs.map((p) => `          <p style="font-size:${escapeHtml(sec.typography.bodySize)};margin:0 0 10px;">${escapeHtml(p)}</p>`).join('\n')}
${buttonsHtml ? `          <div class="wis-actions" style="display:flex;flex-wrap:wrap;gap:10px;margin:12px 0;">\n${buttonsHtml}\n          </div>` : ''}
${mediaHtml ? `          <div class="wis-media-grid">\n${mediaHtml}\n          </div>` : ''}
${sec.cards.length > 0 ? `          <div class="wis-section-card-grid">\n${sec.cards.map((c) => `            <article class="wis-card"><h3>${escapeHtml(c.heading)}</h3><p>${escapeHtml(c.body)}</p></article>`).join('\n')}\n          </div>` : ''}
        </div>
      </section>`;
    })
    .join('\n');

  const standalonePreviewHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(primary?.title ?? 'Reconstructed Preview')}</title>
  <style>
${tokensCss}
${globalCss}
${sectionsCss}
  </style>
</head>
<body>
  <div class="wis-site-shell">
    <header class="wis-header">
      <div class="wis-container wis-header-inner">
        <span class="wis-brand">${escapeHtml(primary?.title ?? 'Reconstructed Site')}</span>
${navHtml ? `        <nav class="wis-nav" style="display:flex;flex-wrap:wrap;gap:14px;">\n${navHtml}\n        </nav>` : ''}
      </div>
    </header>
    <main class="wis-main-content">
${previewSectionsHtml}
    </main>
    <footer class="wis-footer">
      <div class="wis-container">${escapeHtml(primary?.footerText || options.finalUrl)}</div>
    </footer>
  </div>
</body>
</html>`;

  return { files, report, standalonePreviewHtml };
}
