import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

/**
 * Upper-case markers count anywhere. In other cases only TODO and FIXME count,
 * and only at the start or before a colon, because "todo", "hack" and "xxx"
 * also turn up in ordinary text and as placeholders.
 */
const MARKER = /\b(TODO|FIXME|HACK|XXX)\b[:\s]*(.*)/;
const INFORMAL_MARKER = /(?:^\W*(todo|fixme)\b|\b(todo|fixme)(?=\s*:))[:\s]*(.*)/i;

export const todoCommentRule: Rule = {
  id: 'todoComment',
  description: 'TODO / FIXME / HACK marker found in a comment.',
  category: 'Documentation',
  defaultSeverity: 'hint',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];

    for (const comment of unit.comments) {
      const strict = comment.text.match(MARKER);
      const informal = strict ? null : comment.text.match(INFORMAL_MARKER);
      const m = strict ?? (informal && [informal[0], informal[1] ?? informal[2], informal[3]]);
      if (m) {
        const marker = m[1].toUpperCase();
        const detail = m[2].trim();
        findings.push(
          makeFinding(
            this,
            this.defaultSeverity,
            detail ? `${marker}: ${detail}` : `${marker} comment found.`,
            unit.filePath,
            comment.line,
            comment.column
          )
        );
      }
    }

    return findings;
  },
};
