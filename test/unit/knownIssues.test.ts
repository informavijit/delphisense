import { describe, expect, it } from 'vitest';
import { linesFlagged, proc } from '../helpers';

/**
 * Rule bugs that are known but not fixed yet. Each test states the CORRECT
 * behaviour and is marked `it.fails`, so it passes while the bug exists and
 * goes red once the rule is fixed. When that happens, change `it.fails` to `it`
 * and move the test to builtinRules.test.ts.
 */
describe('false positives', () => {
  it.fails('deadCodeAfterExit: Exit on its own line under `if` is conditional', () => {
    expect(linesFlagged('deadCodeAfterExit', proc('if A then', '  Exit;', 'Work;'))).toEqual([]);
  });

  it.fails('redundantBooleanComparison: default parameter values are not comparisons', () => {
    expect(linesFlagged('redundantBooleanComparison', 'procedure P(A: Boolean = False);')).toEqual([]);
  });

  it.fails('redundantBooleanComparison: constants are not comparisons', () => {
    expect(linesFlagged('redundantBooleanComparison', 'const\n  DebugMode = True;')).toEqual([]);
  });

  it.fails('hardcodedSecrets: comparing two variables is not a secret', () => {
    expect(linesFlagged('hardcodedSecrets', 'if Password = ConfirmPassword then')).toEqual([]);
  });

  it.fails('unusedUses: a unit is used when its symbols are, without naming the unit', () => {
    expect(linesFlagged('unusedUses', `uses System.SysUtils;\n${proc('s := IntToStr(1);')}`)).toEqual([]);
  });

  it.fails('resourceLeakMissingTryFinally: a function that returns the object does not own it', () => {
    const source = 'function Make: TList;\nbegin\n  Result := TList.Create;\nend;';
    expect(linesFlagged('resourceLeakMissingTryFinally', source)).toEqual([]);
  });
});

describe('missed findings', () => {
  it.fails('tooManyParameters: headers that span several lines', () => {
    const source = 'procedure P(A, B, C: Integer;\n  D, E, F: Integer);';
    expect(linesFlagged('tooManyParameters', source)).toEqual([1]);
  });

  it.fails('longMethod: class methods', () => {
    const source = `class ${proc(...Array(60).fill('Work;'))}`;
    expect(linesFlagged('longMethod', source)).toEqual([1]);
  });

  it.fails('longMethod: routines that contain a nested routine', () => {
    const source = ['procedure Outer;', '  procedure Inner;', '  begin', '  end;', 'begin', ...Array(60).fill('Work;'), 'end;'];
    expect(linesFlagged('longMethod', source.join('\n'))).toEqual([1]);
  });

  it.fails('deepNesting: a try block must not cancel out a level', () => {
    const source = proc('try', 'finally', 'end;', ...Array(4).fill('if A then begin'), ...Array(4).fill('end;'));
    expect(linesFlagged('deepNesting', source)).toEqual([9]);
  });

  it.fails('emptyExceptFinally: an empty block on one line', () => {
    expect(linesFlagged('emptyExceptFinally', proc('try', '  Work;', 'except end;', 'More;'))).toEqual([5]);
  });

  it.fails('hardcodedSecrets: constants', () => {
    expect(linesFlagged('hardcodedSecrets', "const\n  DB_PASSWORD = 'example';")).toEqual([2]);
  });
});
