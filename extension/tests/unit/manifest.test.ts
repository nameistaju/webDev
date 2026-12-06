import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../../public');

interface ManifestShape {
  manifest_version: number;
  permissions: string[];
  host_permissions?: string[];
  action?: {
    default_popup?: string;
    default_icon?: Record<string, string>;
  };
  icons?: Record<string, string>;
}

describe('MV3 manifest hygiene', () => {
  const manifest = JSON.parse(
    readFileSync(path.join(publicDir, 'manifest.json'), 'utf8'),
  ) as ManifestShape;

  it('uses MV3 with strictly minimal permissions and no default_popup', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'storage']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.action?.default_popup).toBeUndefined();
  });

  it('references existing PNG icon files for every declared icon size', () => {
    const iconPaths = new Set([
      ...Object.values(manifest.icons ?? {}),
      ...Object.values(manifest.action?.default_icon ?? {}),
    ]);
    expect(iconPaths.size).toBeGreaterThanOrEqual(4);
    for (const relPath of iconPaths) {
      expect(existsSync(path.join(publicDir, relPath))).toBe(true);
    }
  });
});
