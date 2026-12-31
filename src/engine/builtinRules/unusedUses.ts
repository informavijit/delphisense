import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

/**
 * Flags units in a `uses` clause when nothing they declare appears in the file.
 *
 * This needs the other unit's source, so it only judges units in the analyzed
 * project or beside the file. RTL and third-party units are left alone: code
 * uses their symbols without naming the unit, so there is nothing to go on.
 * Still a heuristic, so it stays a Hint, not a Warning.
 */
export const unusedUsesRule: Rule = {
  id: 'unusedUses',
  description: 'Unit listed in uses clause but nothing it declares is used in the file.',
  category: 'Code Smell',
  defaultSeverity: 'hint',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    if (!ctx.unitInterface) return findings;

    const code = unit.cleanLines.join('\n').replace(/^[ \t]*uses\b[^;]*;/gim, '');
    const identifiers = new Set((code.match(/[A-Za-z_]\w*/g) || []).map((s) => s.toLowerCase()));

    for (const entry of unit.usesClauseUnits) {
      // A program lists its units to compile them in, not only to refer to them.
      if (entry.section === 'program') continue;

      const declared = ctx.unitInterface(entry.name, unit.filePath);
      if (!declared || declared.mayBeNeededAnyway) continue;

      const shortName = (entry.name.split('.').pop() as string).toLowerCase();
      if (identifiers.has(shortName) || [...declared.names].some((name) => identifiers.has(name))) continue;

      findings.push(
        makeFinding(
          this,
          this.defaultSeverity,
          `Unit '${entry.name}' is listed in uses but does not appear to be used.`,
          unit.filePath,
          entry.line
        )
      );
    }

    return findings;
  },
};
