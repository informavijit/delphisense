import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_CUSTOM_RULES_FILE, loadCustomRules } from '../../src/engine/customRules';
import { analyzeFiles } from '../../src/engine/ruleEngine';
import { DEFAULT_CONFIG } from '../helpers';

const SAMPLE = path.resolve(__dirname, '../../examples/SampleUnit.pas');

let dir: string;
const write = (name: string, content: string) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delphisense-test-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('analyzeFiles', () => {
  it('reports the problems planted in the sample unit', () => {
    const result = analyzeFiles([SAMPLE], { config: DEFAULT_CONFIG });
    const found = result.findings.map((f) => `${f.line} ${f.ruleId}`);
    expect(found).toEqual(
      expect.arrayContaining([
        '16 tooManyParameters',
        '29 todoComment',
        '30 resourceLeakMissingTryFinally',
        '42 deepNesting',
        '48 emptyExceptFinally',
        '52 deadCodeAfterExit',
        '60 hardcodedSecrets',
        '61 sqlInjection',
        '63 commentedOutCode',
      ])
    );
    expect(result.rulesRun).toHaveLength(13);
  });

  it('sorts findings by file, then line', () => {
    const b = write('b.pas', '// TODO');
    const a = write('a.pas', 'x;\n// TODO\n// TODO');
    const { findings } = analyzeFiles([b, a], { config: DEFAULT_CONFIG });
    expect(findings.map((f) => `${path.basename(f.file)}:${f.line}`)).toEqual(['a.pas:2', 'a.pas:3', 'b.pas:1']);
  });

  it('carries on when a file cannot be read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const good = write('good.pas', 'x;\ny;');
    const result = analyzeFiles([path.join(dir, 'missing.pas'), good], { config: DEFAULT_CONFIG });
    expect(result.filesAnalyzed).toEqual([good]);
    expect(result.totalLines).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('checks uses against project sources and leaves other units alone', () => {
    const lib = (name: string, extra = '') =>
      write(`${name}.pas`, `unit ${name};\ninterface\nprocedure ${name}Go;\nimplementation\n${extra}\nend.`);
    lib('Used');
    lib('Idle');
    lib('SideEffects', 'initialization');
    lib('ClassSetup', 'class constructor TFoo.Create;\nbegin\nend;');
    const main = write(
      'Main.pas',
      'unit Main;\ninterface\nuses System.SysUtils, Used, Idle, SideEffects, ClassSetup;\nimplementation\ninitialization\n  UsedGo;\nend.'
    );
    const { findings } = analyzeFiles([main], { config: DEFAULT_CONFIG });
    expect(findings.map((f) => f.message)).toEqual(["Unit 'Idle' is listed in uses but does not appear to be used."]);
  });

  it('runs custom rules, which can be disabled like built-in ones', () => {
    const file = write('a.pas', "x;\n  ShowMessage('hi');");
    const customRulesFilePath = write('rules.json', EXAMPLE_CUSTOM_RULES_FILE);
    const run = (disabledRules: string[]) =>
      analyzeFiles([file], { config: { ...DEFAULT_CONFIG, disabledRules }, customRulesFilePath }).findings;
    expect(run([])).toMatchObject([
      { ruleId: 'noShowMessageInLoop', category: 'Custom', severity: 'hint', line: 2, column: 3 },
    ]);
    expect(run(['noShowMessageInLoop'])).toEqual([]);
  });
});

describe('loadCustomRules', () => {
  it('returns nothing for a missing or malformed file', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadCustomRules(path.join(dir, 'none.json'))).toEqual([]);
    expect(loadCustomRules(write('bad.json', '{'))).toEqual([]);
    expect(loadCustomRules(write('shape.json', '{"rules": 1}'))).toEqual([]);
  });

  it('skips incomplete rules and invalid patterns, and defaults to warning', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rules = [
      { id: 'noMessage', pattern: 'x' },
      { id: 'badRegex', pattern: '(', message: 'm' },
      { id: 'ok', pattern: 'x', message: 'm' },
    ];
    const loaded = loadCustomRules(write('rules.json', JSON.stringify({ rules })));
    expect(loaded.map((r) => [r.id, r.defaultSeverity])).toEqual([['ok', 'warning']]);
  });
});
