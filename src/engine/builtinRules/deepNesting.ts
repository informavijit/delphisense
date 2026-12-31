import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

/**
 * Tracks begin/case nesting depth per routine body and flags the point
 * where it exceeds the configured maximum. `try` and `asm` blocks don't
 * add a level, but are tracked so that their `end` doesn't remove one.
 */
export const deepNestingRule: Rule = {
  id: 'deepNesting',
  description: 'Control-flow nesting exceeds the configured maximum depth.',
  category: 'Code Smell',
  defaultSeverity: 'warning',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const maxDepth = ctx.config.deepNestingMaxDepth;
    const lines = unit.cleanLines;

    for (const routine of unit.routines) {
      const openBlocks: string[] = [];
      let flaggedThisRoutine = false;

      for (let i = routine.bodyStartLine - 1; i < routine.bodyEndLine; i++) {
        for (const [word] of (lines[i] || '').matchAll(/\b(begin|case|try|record|asm|end)\b/gi)) {
          if (word.toLowerCase() === 'end') openBlocks.pop();
          else openBlocks.push(word.toLowerCase());
        }
        const depth = openBlocks.filter((block) => block === 'begin' || block === 'case').length;

        if (depth > maxDepth && !flaggedThisRoutine) {
          const label = routine.className ? `${routine.className}.${routine.name}` : routine.name;
          findings.push(
            makeFinding(
              this,
              this.defaultSeverity,
              `Nesting depth exceeds ${maxDepth} inside '${label}'. Consider extracting a sub-procedure or using guard clauses.`,
              unit.filePath,
              i + 1
            )
          );
          flaggedThisRoutine = true; // one finding per routine, at the deepest onset
        }
      }
    }

    return findings;
  },
};
