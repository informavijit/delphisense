import { describe, expect, it } from 'vitest';
import { analyzeStructure } from '../../src/engine/structuralAnalyzer';

const parse = (...lines: string[]) => analyzeStructure('Test.pas', lines.join('\n'));

describe('analyzeStructure', () => {
  it('reads the unit name and handles every line ending', () => {
    const unit = analyzeStructure('Test.pas', 'unit My.Unit;\r\ninterface\nimplementation\rend.');
    expect(unit.unitName).toBe('My.Unit');
    expect(unit.lines).toHaveLength(4);
  });

  it('reads multi-line uses clauses per section, ignoring comments and `in` paths', () => {
    const unit = parse(
      'unit U;', 'interface', 'uses', '  System.SysUtils, // Commented', "  Foo in 'Foo.pas';",
      'implementation', 'uses Bar;'
    );
    expect(unit.usesClauseUnits).toEqual([
      { name: 'System.SysUtils', line: 3, section: 'interface' },
      { name: 'Foo', line: 3, section: 'interface' },
      { name: 'Bar', line: 7, section: 'implementation' },
    ]);
  });

  it('finds method bodies and skips declarations without one', () => {
    const unit = parse(
      'function Later: Integer; forward;', '', 'constructor TFoo.Create;', 'var', '  i: Integer;',
      'begin', '  case i of', '    1: Work;', '  end;', "  s := 'end'; { end }", 'end;'
    );
    expect(unit.routines).toEqual([
      { name: 'Create', className: 'TFoo', kind: 'constructor', startLine: 3, bodyStartLine: 6, bodyEndLine: 11, bodyLineCount: 6 },
    ]);
  });

  it('does not mistake // inside a string for a comment', () => {
    const unit = parse("Url := 'http://example.com'; // real");
    expect(unit.comments.map((c) => c.text)).toEqual(['real']);
  });
});
