import * as fs from 'fs';
import * as path from 'path';
import { cleanSource } from './structuralAnalyzer';

/** What a unit's interface section makes available. All names are lower-cased. */
export interface UnitInterface {
  names: Set<string>;
  /** Records and dynamic arrays, which are never freed. */
  valueTypes: Set<string>;
  /**
   * True when a file may need the unit even if it uses none of these names:
   * the unit runs code at startup, or its interface pulls in an include file.
   */
  mayBeNeededAnyway: boolean;
}

/** Returns undefined when the unit's source isn't available. */
export type UnitInterfaceLookup = (unitName: string, fromFile: string) => UnitInterface | undefined;

/**
 * Builds a lookup over the files being analyzed, plus units that sit beside
 * the file that uses them. Sources are read on demand and cached.
 */
export function createUnitInterfaceLookup(filePaths: string[]): UnitInterfaceLookup {
  const pathsByUnit = new Map<string, string[]>();
  for (const filePath of filePaths) {
    const key = path.basename(filePath, path.extname(filePath)).toLowerCase();
    pathsByUnit.set(key, [...(pathsByUnit.get(key) ?? []), filePath]);
  }
  const cache = new Map<string, UnitInterface | undefined>();

  return (unitName, fromFile) => {
    const known = pathsByUnit.get(unitName.toLowerCase()) ?? [];
    if (known.length > 1) return undefined; // two units share the name; can't tell which is meant
    const unitPath = known[0] ?? path.join(path.dirname(fromFile), `${unitName}.pas`);

    if (!cache.has(unitPath)) {
      let declared: UnitInterface | undefined;
      try {
        declared = extractUnitInterface(fs.readFileSync(unitPath, 'utf8'));
      } catch {
        declared = undefined; // no source available, e.g. an RTL or third-party unit
      }
      cache.set(unitPath, declared);
    }
    return cache.get(unitPath);
  };
}

/**
 * Reads a unit's interface section. Class members are included in the names,
 * because class helpers are used through their members alone. Collecting too
 * many names only makes the unusedUses rule quieter, never wrong.
 */
export function extractUnitInterface(source: string): UnitInterface | undefined {
  const rawLines = source.split(/\r\n|\r|\n/);
  const { cleanLines } = cleanSource(rawLines);

  const start = cleanLines.findIndex((l) => /^\s*interface\s*$/i.test(l));
  const end = cleanLines.findIndex((l) => /^\s*implementation\b/i.test(l));
  if (start === -1 || end < start) return undefined;

  const mayBeNeededAnyway =
    cleanLines.slice(end).some((l) => /^\s*(initialization|class\s+constructor)\b/i.test(l)) ||
    rawLines.slice(start, end).some((l) => /\{\$I(NCLUDE)?\s/i.test(l));

  const text = cleanLines
    .slice(start + 1, end)
    .join('\n')
    .replace(/^\s*uses\b[^;]*;/im, '')
    // Parameter names are not visible to other units.
    .replace(/\b((?:procedure|function|constructor|destructor|operator|property)\b\s*[\w.<>,]*)\s*[([][^()[\]]*[)\]]/gi, '$1');

  const names = new Set<string>();
  const declaration = /\b(?:procedure|function|property|operator)\s+([A-Za-z_]\w*)|\b([A-Za-z_]\w*)\s*(?=[=:,)<])/gi;
  for (const m of text.matchAll(declaration)) names.add((m[1] ?? m[2]).toLowerCase());
  // `[MVCPath]` refers to the class MVCPathAttribute.
  for (const name of [...names]) {
    if (/.attribute$/.test(name)) names.add(name.replace(/attribute$/, ''));
  }
  return { names, valueTypes: extractValueTypes(text), mayBeNeededAnyway };
}

/** Lower-cased names of the records and dynamic arrays declared in comment-free source. */
export function extractValueTypes(cleanText: string): Set<string> {
  const declaration = /\b(T\w+)(?:<[^>=]*>)?\s*=\s*(?:packed\s+)?(?:record\b(?!\s+helper)|array\b|TArray\s*<)/gi;
  return new Set([...cleanText.matchAll(declaration)].map((m) => m[1].toLowerCase()));
}
