import * as fs from 'fs';
import * as path from 'path';
import { cleanSource } from './structuralAnalyzer';

/** Lower-cased names a unit makes available, or undefined when that can't be determined. */
export type DeclaredNamesLookup = (unitName: string, fromFile: string) => Set<string> | undefined;

/**
 * Builds a lookup over the files being analyzed, plus units that sit beside
 * the file that uses them. Sources are read on demand and cached.
 */
export function createDeclaredNamesLookup(filePaths: string[]): DeclaredNamesLookup {
  const pathsByUnit = new Map<string, string[]>();
  for (const filePath of filePaths) {
    const key = path.basename(filePath, path.extname(filePath)).toLowerCase();
    pathsByUnit.set(key, [...(pathsByUnit.get(key) ?? []), filePath]);
  }
  const cache = new Map<string, Set<string> | undefined>();

  return (unitName, fromFile) => {
    const known = pathsByUnit.get(unitName.toLowerCase()) ?? [];
    if (known.length > 1) return undefined; // two units share the name; can't tell which is meant
    const unitPath = known[0] ?? path.join(path.dirname(fromFile), `${unitName}.pas`);

    if (!cache.has(unitPath)) {
      let names: Set<string> | undefined;
      try {
        names = extractDeclaredNames(fs.readFileSync(unitPath, 'utf8'));
      } catch {
        names = undefined; // no source available, e.g. an RTL or third-party unit
      }
      cache.set(unitPath, names);
    }
    return cache.get(unitPath);
  };
}

/**
 * Names declared in a unit's interface section. Class members are included,
 * because class helpers are used through their members alone. Collecting too
 * many names only makes the unusedUses rule quieter, never wrong.
 *
 * Returns undefined when absence of these names would not prove the unit is
 * unused: it has an initialization section (so it may be listed for its side
 * effects), or its interface pulls in an include file.
 */
export function extractDeclaredNames(source: string): Set<string> | undefined {
  const rawLines = source.split(/\r\n|\r|\n/);
  const { cleanLines } = cleanSource(rawLines);

  const start = cleanLines.findIndex((l) => /^\s*interface\s*$/i.test(l));
  const end = cleanLines.findIndex((l) => /^\s*implementation\b/i.test(l));
  if (start === -1 || end < start) return undefined;
  if (cleanLines.slice(end).some((l) => /^\s*initialization\b/i.test(l))) return undefined;
  if (rawLines.slice(start, end).some((l) => /\{\$I(NCLUDE)?\s/i.test(l))) return undefined;

  const text = cleanLines
    .slice(start + 1, end)
    .join('\n')
    .replace(/^\s*uses\b[^;]*;/im, '')
    // Parameter names are not visible to other units.
    .replace(/\b((?:procedure|function|constructor|destructor|operator|property)\b\s*[\w.<>,]*)\s*[([][^()[\]]*[)\]]/gi, '$1');

  const names = new Set<string>();
  const declaration = /\b(?:procedure|function|property|operator)\s+([A-Za-z_]\w*)|\b([A-Za-z_]\w*)\s*(?=[=:,)<])/gi;
  for (const m of text.matchAll(declaration)) names.add((m[1] ?? m[2]).toLowerCase());
  return names;
}
