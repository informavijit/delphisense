import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

/**
 * Flags a statement that immediately follows an unconditional `Exit;` /
 * `Exit(...)` / `raise ...;` / `Abort;` within the same begin/end block,
 * since it can never execute. Intentionally conservative: only fires when
 * the next non-blank line is a plain statement, not `end`, not a label,
 * and not another block terminator — to keep false positives low. A
 * terminator that is itself the body of an `if`, `else`, loop, handler or
 * case label on an earlier line is conditional, so it is skipped too.
 */
export const deadCodeAfterExitRule: Rule = {
  id: 'deadCodeAfterExit',
  description: 'Unreachable statement immediately after Exit/raise/Abort.',
  category: 'Bug',
  defaultSeverity: 'warning',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const lines = unit.cleanLines;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();

      const isTerminator =
        /^(exit)\s*(\(.*\))?\s*;\s*$/i.test(trimmed) ||
        /^raise\b.*;\s*$/i.test(trimmed) ||
        /^abort\s*;\s*$/i.test(trimmed);

      if (!isTerminator) continue;

      let p = i - 1;
      while (p >= 0 && lines[p].trim().length === 0) p--;
      if (p >= 0 && /(\b(then|else|do)|:)\s*$/i.test(lines[p])) continue;

      // Find next non-blank line.
      let j = i + 1;
      while (j < lines.length && lines[j].trim().length === 0) j++;
      if (j >= lines.length) continue;

      const next = lines[j].trim();
      if (/^(end\b|until\b|else\b|except\b|finally\b)/i.test(next)) continue; // legitimate block close
      if (/^\w+\s*:(?!=)/.test(next)) continue; // goto or case label
      // A conditional-compilation directive in between may remove the terminator.
      if (unit.lines.slice(i, j + 1).some((l) => l.includes('{$'))) continue;

      findings.push(
        makeFinding(
          this,
          this.defaultSeverity,
          `Statement is unreachable — it follows an unconditional Exit/raise/Abort.`,
          unit.filePath,
          j + 1
        )
      );
    }

    return findings;
  },
};
