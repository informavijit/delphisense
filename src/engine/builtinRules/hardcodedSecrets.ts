import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

const SECRET_NAME = '\\b\\w*(?:Password|Secret|Api_?Key|Auth_?Token|Private_?Key|Access_?Key)';

/** `DBPassword := 'value'` */
const ASSIGNMENT = new RegExp(`${SECRET_NAME}\\w*\\s*:=\\s*'[^']{3,}'`, 'i');

/**
 * `DB_PASSWORD = 'value';` or `Password: string = 'value'`. The name must end in
 * the secret word and the value must not contain spaces, so that captions such as
 * `PasswordLabel = 'Password'` or `SInvalidPassword = 'Wrong password'` don't match.
 */
const CONSTANT = new RegExp(
  `(?:^\\s*(?:const\\s+)?${SECRET_NAME}|${SECRET_NAME}\\s*:\\s*[\\w.]+)\\s*=\\s*'[^'\\s]{3,}'`,
  'i'
);

/** `Password=value` inside a string literal */
const CONNECTION_STRING = /\bPassword\s*=\s*[^;'"]{3,}/i;

/**
 * Flags hardcoded credentials, secret keys, passwords, and API tokens in Delphi source files.
 */
export const hardcodedSecretsRule: Rule = {
  id: 'hardcodedSecrets',
  description: 'Possible hardcoded secret, API key, or password in source code.',
  category: 'Security',
  defaultSeverity: 'error',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const lines = unit.uncommentedLines;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const literals = line.match(/'[^']*'/g) || [];

      const isSecret =
        ASSIGNMENT.test(line) || CONSTANT.test(line) || literals.some((literal) => CONNECTION_STRING.test(literal));

      if (isSecret) {
        findings.push(
          makeFinding(
            this,
            this.defaultSeverity,
            `Hardcoded secret detected: Avoid storing hardcoded credentials or keys in source code. Use environment variables or secure configuration.`,
            unit.filePath,
            i + 1
          )
        );
      }
    }

    return findings;
  },
};
