import type { AiInterpretationResult, WebsiteIntelligencePackage } from '@wis/shared-types';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CompanionSecurityError,
  resolveApprovedOutputDirectory,
  sanitizeFolderSlug,
} from './security.js';

const MAX_RETAINED_SNAPSHOTS = 15;
const SAFE_SNAPSHOT_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function assertValidSnapshotId(id: string): string {
  const trimmed = id.trim();
  if (!SAFE_SNAPSHOT_ID_RE.test(trimmed)) {
    throw new CompanionSecurityError(
      'INVALID_SNAPSHOT_ID',
      'Invalid intelligence snapshot id.',
      400,
    );
  }
  return trimmed;
}

export async function getIntelligenceRootDir(approvedRootDir: string): Promise<string> {
  return resolveApprovedOutputDirectory(approvedRootDir, 'intelligence', 'intelligence');
}

export async function saveIntelligenceSnapshot(
  approvedRootDir: string,
  snapshot: WebsiteIntelligencePackage,
): Promise<{ readonly snapshotDir: string; readonly latestPath: string }> {
  const safeId = assertValidSnapshotId(snapshot.id);
  const intelRoot = await getIntelligenceRootDir(approvedRootDir);
  const slug = sanitizeFolderSlug(snapshot.pageTitle || snapshot.pageUrl || safeId, safeId);
  const folderName = `${slug.slice(0, 32)}-${safeId.slice(-8)}`;
  const snapshotDir = await resolveApprovedOutputDirectory(intelRoot, folderName, folderName);

  const packagePath = path.join(snapshotDir, 'website-intelligence.json');
  await fs.writeFile(packagePath, JSON.stringify(snapshot, null, 2), 'utf8');

  const latestPath = path.join(intelRoot, 'latest.json');
  await fs.writeFile(
    latestPath,
    JSON.stringify(
      {
        id: snapshot.id,
        pageUrl: snapshot.pageUrl,
        pageTitle: snapshot.pageTitle,
        createdAt: snapshot.createdAt,
        packagePath,
      },
      null,
      2,
    ),
    'utf8',
  );

  // Prune older snapshot folders beyond MAX_RETAINED_SNAPSHOTS
  try {
    const entries = await fs.readdir(intelRoot, { withFileTypes: true });
    const dirs: { name: string; mtimeMs: number }[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(intelRoot, entry.name);
      const stat = await fs.stat(full);
      dirs.push({ name: entry.name, mtimeMs: stat.mtimeMs });
    }
    if (dirs.length > MAX_RETAINED_SNAPSHOTS) {
      dirs.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const stale of dirs.slice(MAX_RETAINED_SNAPSHOTS)) {
        const stalePath = path.join(intelRoot, stale.name);
        await fs.rm(stalePath, { recursive: true, force: true });
      }
    }
  } catch {
    // Non-fatal pruning error
  }

  return { snapshotDir, latestPath };
}

export async function readLatestIntelligenceSnapshot(
  approvedRootDir: string,
): Promise<WebsiteIntelligencePackage | null> {
  const intelRoot = await getIntelligenceRootDir(approvedRootDir);
  const latestPath = path.join(intelRoot, 'latest.json');
  try {
    const metaRaw = await fs.readFile(latestPath, 'utf8');
    const meta = JSON.parse(metaRaw) as { readonly packagePath?: string };
    if (!meta.packagePath) return null;
    const resolved = path.resolve(meta.packagePath);
    const rel = path.relative(intelRoot, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new CompanionSecurityError(
        'PATH_TRAVERSAL_BLOCKED',
        'Snapshot path escaped root.',
        403,
      );
    }
    const pkgRaw = await fs.readFile(resolved, 'utf8');
    return JSON.parse(pkgRaw) as WebsiteIntelligencePackage;
  } catch {
    return null;
  }
}

export async function readIntelligenceSnapshotById(
  approvedRootDir: string,
  snapshotId?: string,
): Promise<WebsiteIntelligencePackage | null> {
  if (!snapshotId || snapshotId.trim() === '' || snapshotId.trim() === 'latest') {
    return readLatestIntelligenceSnapshot(approvedRootDir);
  }
  const safeId = assertValidSnapshotId(snapshotId);
  const intelRoot = await getIntelligenceRootDir(approvedRootDir);
  const entries = await fs.readdir(intelRoot, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgPath = path.join(intelRoot, entry.name, 'website-intelligence.json');
    try {
      const parsed = JSON.parse(await fs.readFile(pkgPath, 'utf8')) as WebsiteIntelligencePackage;
      if (parsed.id === safeId) return parsed;
    } catch {
      // skip invalid file
    }
  }
  return null;
}

const LATEST_AI_FILENAME = 'latest-ai-interpretation.json';
const AI_SECTION_MARKER = '## AI Visual Interpretation (Inferred — Non-Authoritative)';

function buildAiAppendixMarkdown(ai: AiInterpretationResult): string {
  const lines: string[] = [
    ``,
    AI_SECTION_MARKER,
    `- **Provider:** \`${ai.provider}\` (\`${ai.model}\`) · Task: \`${ai.task}\``,
    `- **Precedence Notice:** Browser-observed DOM, CSS, and motion measurements take precedence over any AI visual interpretation below.`,
    ``,
    ai.summaryMarkdown.trim(),
  ];
  if (ai.unknowns.length > 0) {
    lines.push(``, `### Unestablished / Unknowns`, ...ai.unknowns.map((u) => `- ${u}`));
  }
  return lines.join('\n');
}

export async function saveLatestAiInterpretation(
  approvedRootDir: string,
  interpretation: AiInterpretationResult,
): Promise<{ readonly path: string; readonly enrichedSnapshotId: string | null }> {
  const intelRoot = await getIntelligenceRootDir(approvedRootDir);
  const aiPath = path.join(intelRoot, LATEST_AI_FILENAME);
  await fs.writeFile(aiPath, JSON.stringify(interpretation, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });

  let enrichedSnapshotId: string | null = null;
  try {
    const latestPath = path.join(intelRoot, 'latest.json');
    const meta = JSON.parse(await fs.readFile(latestPath, 'utf8')) as {
      readonly packagePath?: string;
    };
    if (meta.packagePath) {
      const resolved = path.resolve(meta.packagePath);
      const rel = path.relative(intelRoot, resolved);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        const pkg = JSON.parse(await fs.readFile(resolved, 'utf8')) as WebsiteIntelligencePackage;
        if (!interpretation.pageUrl || pkg.pageUrl === interpretation.pageUrl) {
          const appendix = buildAiAppendixMarkdown(interpretation);
          const nextDesignMd = pkg.designMarkdown.includes(AI_SECTION_MARKER)
            ? pkg.designMarkdown.slice(0, pkg.designMarkdown.indexOf(AI_SECTION_MARKER)).trimEnd() +
              appendix
            : pkg.designMarkdown.trimEnd() + appendix;
          const nextPrompt = pkg.recreationPrompt.includes(AI_SECTION_MARKER)
            ? pkg.recreationPrompt
                .slice(0, pkg.recreationPrompt.indexOf(AI_SECTION_MARKER))
                .trimEnd() + appendix
            : pkg.recreationPrompt.trimEnd() + appendix;
          const updated: WebsiteIntelligencePackage = {
            ...pkg,
            aiInterpretation: interpretation,
            designMarkdown: nextDesignMd,
            recreationPrompt: nextPrompt,
          };
          await fs.writeFile(resolved, JSON.stringify(updated, null, 2), 'utf8');
          enrichedSnapshotId = pkg.id;
        }
      }
    }
  } catch {
    // No existing snapshot to enrich yet — standalone AI interpretation is still stored
  }

  return { path: aiPath, enrichedSnapshotId };
}

export async function readLatestAiInterpretation(
  approvedRootDir: string,
): Promise<AiInterpretationResult | null> {
  const intelRoot = await getIntelligenceRootDir(approvedRootDir);
  const aiPath = path.join(intelRoot, LATEST_AI_FILENAME);
  try {
    return JSON.parse(await fs.readFile(aiPath, 'utf8')) as AiInterpretationResult;
  } catch {
    return null;
  }
}
