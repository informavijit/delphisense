import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

/**
 * Flags redundant comparisons against boolean literals (e.g., `if (IsActive = True) then`
 * or `if (IsValid = False) then`). Recommends idiomatic expressions (`if IsActive then`
 * or `if not IsValid then`).
 */
export const redundantBooleanComparisonRule: Rule = {
  id: 'redundantBooleanComparison',
  description: 'Redundant comparison to boolean literal (e.g., = True or = False).',
  category: 'Code Smell',
  defaultSeverity: 'hint',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const lines = unit.cleanLines;

    // Pattern to catch boolean literal comparisons: = True, = False, <> True, <> False
    const redundantBoolRegex = /\b([A-Za-z_]\w*|\))\s*(=|<>)\s*(True|False)\b/gi;
    // `Name = True;` on its own is a constant declaration
    const constantRegex = /^\s*(const\s+)?(\w+\s*=\s*(?:(?:True|False)\s*)+;\s*)+$/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (constantRegex.test(line)) continue;

      // Skip `Name: Boolean = True`, which sets a default or initial value
      const match = [...line.matchAll(redundantBoolRegex)].find((m) => !/:\s*[\w.]*$/.test(line.slice(0, m.index)));
      if (match) {
        const operator = match[2];
        const boolLiteral = match[3];
        const isTrue = boolLiteral.toLowerCase() === 'true';
        const isEquals = operator === '=';

        let suggestion = 'if Expression then';
        if ((isEquals && !isTrue) || (!isEquals && isTrue)) {
          suggestion = 'if not Expression then';
        }

        findings.push(
          makeFinding(
            this,
            this.defaultSeverity,
            `Redundant boolean comparison '${operator} ${boolLiteral}'. Use idiomatic boolean syntax instead (e.g. '${suggestion}').`,
            unit.filePath,
            i + 1
          )
        );
      }
    }

    return findings;
  },
};
