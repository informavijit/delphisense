import { Rule, ParsedUnit, RuleContext, Finding, makeFinding } from '../model';

const SECRET_NAME = '\\b\\w*(?:Password|Secret|Api_?Key|Auth_?Token|Private_?Key|Access_?Key)';

/** Endings that make a name describe a secret instead of holding one, e.g. `APIKeyHeaderName`. */
const DESCRIBES_SECRET = '_?(?:Name|Header|Field|Column|Param|Label|Caption|Prompt|Hint|Message|Error|Url|File|Path|Prefix|Mode|Char|Type)';

/** Masks and values filled in later: `***`, `%s`, `:Password`, `<password>`, `{password}`, `?` */
const NOT_PLACEHOLDER = "(?!(?:\\*+|%\\w|:\\w+|<[^>]*>|\\$?\\{[^}]*\\}|\\?)(?:[\\s;&,)'\"]|$))";

/** `DBPassword := 'value'` */
const ASSIGNMENT = new RegExp(`${SECRET_NAME}(?!${DESCRIBES_SECRET})\\w*\\s*:=\\s*'${NOT_PLACEHOLDER}[^']{3,}'`, 'i');

/**
 * `DB_PASSWORD = 'value';` or `Password: string = 'value'`. The name must end in
 * the secret word and the value must not contain spaces, so that captions such as
 * `PasswordLabel = 'Password'` or `SInvalidPassword = 'Wrong password'` don't match.
 */
const CONSTANT = new RegExp(
  `(?:^\\s*(?:const\\s+)?${SECRET_NAME}|${SECRET_NAME}\\s*:\\s*[\\w.]+)\\s*=\\s*'${NOT_PLACEHOLDER}[^'\\s]{3,}'`,
  'i'
);

/** `Password=value` inside a string literal */
const CONNECTION_STRING = new RegExp(`\\bPassword\\s*=\\s*${NOT_PLACEHOLDER}[^\\s;'"][^;'"]{2,}`, 'i');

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
