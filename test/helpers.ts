import { BUILTIN_RULES } from '../src/engine/ruleEngine';
import { analyzeStructure } from '../src/engine/structuralAnalyzer';
import { DelphiSenseConfig, Finding } from '../src/engine/model';

/** Same defaults as the settings in package.json. */
export const DEFAULT_CONFIG: DelphiSenseConfig = {
  longMethodMaxLines: 60,
  deepNestingMaxDepth: 4,
  maxLineLength: 120,
  disabledRules: [],
};

/** Runs one built-in rule against Pascal source held in a string. */
export function runRule(ruleId: string, source: string, config: Partial<DelphiSenseConfig> = {}): Finding[] {
  const rule = BUILTIN_RULES.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`Unknown rule '${ruleId}'`);
  return rule.check(analyzeStructure('Test.pas', source), { config: { ...DEFAULT_CONFIG, ...config } });
}

/** Line numbers of the findings, which is what most tests care about. */
export function linesFlagged(ruleId: string, source: string, config?: Partial<DelphiSenseConfig>): number[] {
  return runRule(ruleId, source, config).map((f) => f.line);
}

/** Wraps statements in a procedure. The first statement is on line 3. */
export function proc(...body: string[]): string {
  return ['procedure TFoo.Run;', 'begin', ...body, 'end;'].join('\n');
}
