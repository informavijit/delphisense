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

  const names = (...lines: string[]) => parse(...lines).routines.map((r) => `${r.name}:${r.startLine}-${r.bodyEndLine}`);

  it('finds routines with multi-line headers, nested routines and generics', () => {
    expect(
      names(
        'procedure TFoo.Outer(A: Integer;', '  B: string);', 'type', '  TRec = record', '    X: Integer;', '  end;',
        '  function Inner: Integer;', '  begin', '  end;', 'begin', 'end;',
        'class function TBox<T>.Make<U: class>: TList<T>;', 'begin', 'end;'
      )
    ).toEqual(['Outer:1-11', 'Inner:7-9', 'Make<U: class>:12-14']);
  });

  it('ignores declarations in the interface section and in local classes', () => {
    expect(
      names(
        'unit U;', 'interface', 'procedure A;', 'implementation', 'type', '  TLocal = class(TObject)',
        '    procedure M;', '  end;', '  TOther = class;', 'procedure A;', 'begin', 'end;', 'initialization', 'begin', 'end;', 'end.'
      )
    ).toEqual(['A:10-12']);
  });

  it('recovers when conditional branches each open a block', () => {
    const twice = (line: string) => ['{$IFDEF A}', line, '{$ELSE}', line, '{$ENDIF}'];
    expect(names('procedure TFoo.A;', ...twice('begin'), 'end;', 'procedure TFoo.B;', 'begin', 'end;')).toEqual(['B:8-10']);
    expect(names('type', ...twice('  T = record'), '  end;', 'procedure B;', 'begin', 'end;')).toEqual(['B:8-10']);
  });

  it('blanks comments but keeps strings and columns in uncommentedLines', () => {
    const unit = parse("{ a } x := 'b'; // c");
    expect(unit.uncommentedLines).toEqual(["      x := 'b';     "]);
    expect(unit.cleanLines).toEqual(['      x :=    ;     ']);
  });

  it('does not mistake // inside a string for a comment', () => {
    const unit = parse("Url := 'http://example.com'; // real");
    expect(unit.comments.map((c) => c.text)).toEqual(['real']);
  });
});
