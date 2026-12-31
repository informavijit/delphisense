import { BUILTIN_RULES } from '../src/engine/ruleEngine';
import { analyzeStructure } from '../src/engine/structuralAnalyzer';
import { extractUnitInterface } from '../src/engine/unitInterface';
import { DelphiSenseConfig, Finding } from '../src/engine/model';

/** Same defaults as the settings in package.json. */
export const DEFAULT_CONFIG: DelphiSenseConfig = {
  longMethodMaxLines: 60,
  deepNestingMaxDepth: 4,
  maxLineLength: 120,
  disabledRules: [],
};

/** Units the test sources can use. Any other unit has no source available. */
const UNITS: Record<string, string> = {
  Helpers: 'unit Helpers;\ninterface\ntype\n  TColor = (Red, Green);\n  TSpan = record end;\n  MarkerAttribute = class(TCustomAttribute) end;\nfunction Trim2(Value: string): string;\nimplementation\nend.',
};

/** Runs one built-in rule against Pascal source held in a string. */
export function runRule(ruleId: string, source: string, config: Partial<DelphiSenseConfig> = {}): Finding[] {
  const rule = BUILTIN_RULES.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`Unknown rule '${ruleId}'`);
  return rule.check(analyzeStructure('Test.pas', source), {
    config: { ...DEFAULT_CONFIG, ...config },
    unitInterface: (name) => (UNITS[name] ? extractUnitInterface(UNITS[name]) : undefined),
  });
}

/** Line numbers of the findings, which is what most tests care about. */
export function linesFlagged(ruleId: string, source: string, config?: Partial<DelphiSenseConfig>): number[] {
  return runRule(ruleId, source, config).map((f) => f.line);
}

/** Wraps statements in a procedure. The first statement is on line 3. */
export function proc(...body: string[]): string {
  return ['procedure TFoo.Run;', 'begin', ...body, 'end;'].join('\n');
}
