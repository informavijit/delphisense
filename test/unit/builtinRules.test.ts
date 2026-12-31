import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES } from '../../src/engine/ruleEngine';
import { linesFlagged, proc, runRule } from '../helpers';

describe('unusedUses', () => {
  const source = (body: string) => `unit U;\ninterface\nuses\n  System.SysUtils, Helpers;\nimplementation\n${body}\nend.`;

  it('flags a project unit when nothing it declares is used', () => {
    const findings = runRule('unusedUses', source('Value := 1; // Red'));
    expect(findings.map((f) => f.message)).toEqual([
      "Unit 'Helpers' is listed in uses but does not appear to be used.",
    ]);
    expect(findings[0].line).toBe(3); // reported on the `uses` line
  });

  it.each(['c := red;', 's := Trim2(s);', 'Helpers.Go;', 'x: TColor;', '[Marker]'])('accepts a unit used by %s', (body) => {
    expect(runRule('unusedUses', source(body))).toEqual([]);
  });
});

describe('longMethod', () => {
  const body = (n: number) => proc(...Array(n).fill('  Work;'));

  it('counts begin and end, and flags only above the default of 60', () => {
    expect(linesFlagged('longMethod', body(58))).toEqual([]);
    expect(linesFlagged('longMethod', body(59))).toEqual([1]);
  });

  it('honours the configured maximum and names the method', () => {
    const [finding] = runRule('longMethod', body(5), { longMethodMaxLines: 6 });
    expect(finding.message).toContain("Procedure 'TFoo.Run' body is 7 lines (max recommended: 6)");
  });

  it('measures class methods', () => {
    expect(linesFlagged('longMethod', `class ${body(59)}`)).toEqual([1]);
  });

  it('measures the outer routine without its nested routine', () => {
    const source = (n: number) =>
      ['procedure Outer;', '  procedure Inner;', '  begin', '  end;', 'begin', ...Array(n).fill('Work;'), 'end;'].join('\n');
    expect(linesFlagged('longMethod', source(58))).toEqual([]);
    expect(linesFlagged('longMethod', source(59))).toEqual([1]);
  });
});

describe('emptyExceptFinally', () => {
  it.each(['except', 'finally'])('flags an empty %s block', (keyword) => {
    const [finding] = runRule('emptyExceptFinally', proc('try', '  Work;', keyword, 'end;'));
    expect(finding.line).toBe(5);
    expect(finding.message).toContain(`Empty '${keyword}' block`);
  });

  it('treats a block holding only a // comment as empty', () => {
    expect(linesFlagged('emptyExceptFinally', proc('try', 'except', '  // ignore', 'end;'))).toEqual([4]);
  });

  it('accepts blocks with statements', () => {
    expect(linesFlagged('emptyExceptFinally', proc('try', 'except', '  Log;', 'end;'))).toEqual([]);
    expect(linesFlagged('emptyExceptFinally', proc('try', 'finally', '  List.Free;', 'end;'))).toEqual([]);
  });

  it('flags an empty block on one line', () => {
    expect(linesFlagged('emptyExceptFinally', proc('try', '  Work;', 'except end;', 'More;'))).toEqual([5]);
  });
});

describe('todoComment', () => {
  it.each(['TODO', 'FIXME', 'HACK', 'XXX'])('flags %s', (marker) => {
    const [finding] = runRule('todoComment', `x := 1; // ${marker}: tidy up`);
    expect(finding).toMatchObject({ line: 1, column: 9, message: `${marker}: tidy up` });
  });

  it('reads brace comments', () => {
    expect(linesFlagged('todoComment', '{ TODO: later }')).toEqual([1]);
  });

  it('ignores markers in strings, code and longer words', () => {
    expect(linesFlagged('todoComment', "s := '// TODO';\nTodo := 1;\n// TodoList is a class")).toEqual([]);
  });

  it('accepts other cases of TODO and FIXME at the start or before a colon', () => {
    expect(linesFlagged('todoComment', '// todo tidy up\n// later, fixme: x\n{ Todo -oMe : y }')).toEqual([1, 2, 3]);
  });

  it('ignores placeholders and ordinary words', () => {
    expect(linesFlagged('todoComment', '// where xxx is a number\n// a hack is not needed\n// guarda todo el texto')).toEqual([]);
  });
});

describe('deepNesting', () => {
  const nested = (n: number) => proc(...Array(n).fill('if A then begin'), ...Array(n).fill('end;'));

  it('counts the routine body as the first level', () => {
    expect(linesFlagged('deepNesting', nested(3))).toEqual([]);
    expect(linesFlagged('deepNesting', nested(4))).toEqual([6]);
  });

  it('honours the configured maximum and reports once per routine', () => {
    expect(linesFlagged('deepNesting', nested(4), { deepNestingMaxDepth: 2 })).toEqual([4]);
  });

  it('does not let a try block add or cancel a level', () => {
    const wrapped = (n: number) => proc('try', 'finally', 'end;', ...Array(n).fill('if A then begin'), ...Array(n).fill('end;'));
    expect(linesFlagged('deepNesting', wrapped(3))).toEqual([]);
    expect(linesFlagged('deepNesting', wrapped(4))).toEqual([9]);
  });
});

describe('deadCodeAfterExit', () => {
  it.each(['Exit;', 'Exit(1);', "raise Exception.Create('x');", 'Abort;'])('flags a statement after %s', (stop) => {
    expect(linesFlagged('deadCodeAfterExit', proc(stop, '', 'Work;'))).toEqual([5]);
  });

  it.each(['end;', 'else', 'except', 'finally', 'until Done;'])('accepts %s after Exit', (next) => {
    expect(linesFlagged('deadCodeAfterExit', `Exit;\n${next}`)).toEqual([]);
  });

  it('accepts a guard clause on one line', () => {
    expect(linesFlagged('deadCodeAfterExit', proc('if A then Exit;', 'Work;'))).toEqual([]);
  });

  it.each(['if A then', 'if A then Foo else', 'for x in List do', 'on E: Exception do', '1:', 'if A then // why'])(
    'accepts Exit on the line after %s',
    (line) => {
      expect(linesFlagged('deadCodeAfterExit', proc(line, '  Exit;', 'Work;'))).toEqual([]);
    }
  );

  it('still flags a statement after Exit inside a conditional block', () => {
    expect(linesFlagged('deadCodeAfterExit', proc('if A then', 'begin', '  Exit;', '  Work;', 'end;'))).toEqual([6]);
  });

  it('accepts code after a conditionally compiled Exit', () => {
    expect(linesFlagged('deadCodeAfterExit', proc('{$IFDEF DEMO}', 'Exit;', '{$ENDIF}', 'Work;'))).toEqual([]);
  });
});

describe('longLine', () => {
  it('flags only lines above the default of 120, at the first extra column', () => {
    const findings = runRule('longLine', `${'x'.repeat(120)}\n${'x'.repeat(121)}`);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ line: 2, column: 121 });
  });

  it('honours the configured maximum', () => {
    expect(linesFlagged('longLine', 'x'.repeat(81), { maxLineLength: 80 })).toEqual([1]);
  });
});

describe('resourceLeakMissingTryFinally', () => {
  const rule = 'resourceLeakMissingTryFinally';

  it('flags an object created without try..finally', () => {
    const [finding] = runRule(rule, proc('List := TStringList.Create;', 'List.Free;'));
    expect(finding.line).toBe(3);
    expect(finding.message).toContain("Object 'List'");
  });

  it.each(['List.Free;', 'FreeAndNil(List);'])('accepts try..finally with %s', (free) => {
    expect(linesFlagged(rule, proc('List := TStringList.Create;', 'try', 'finally', free, 'end;'))).toEqual([]);
  });

  it('flags a try..finally that frees something else', () => {
    expect(linesFlagged(rule, proc('List := TStringList.Create;', 'try', 'finally', 'Other.Free;', 'end;'))).toEqual([3]);
  });

  it('accepts a function that returns the object it creates', () => {
    expect(linesFlagged(rule, 'function Make: TList;\nbegin\n  Result := TList.Create;\nend;')).toEqual([]);
  });

  describe('objects something else is responsible for', () => {
    const inProc = (declarations: string, ...body: string[]) =>
      ['procedure TFoo.Run(out AOut: TBar);', declarations, 'begin', ...body, 'end;'].join('\n');

    it.each([
      ['added to a list', ['Item := TBar.Create;', "Item.Name := 'x';", 'FItems.Add(Item);']],
      ['added through a cast', ['Item := TBar.Create;', 'FItems.AddObject(Name, TObject(Item));']],
      ['added inside a new object', ['Item := TBar.Create;', 'FItems.Add(TWrapper.Create(1, Item));']],
      ['appended to an array', ['Item := TBar.Create;', 'FItems := FItems + [Item];']],
      ['assigned to a property', ['Item := TBar.Create;', 'Other.Child := Item;']],
      ['created into a property', ['Other.Child := TBar.Create;']],
      ['returned with Exit', ['Item := TBar.Create;', 'Exit(Item);']],
      ['returned through an out parameter', ['AOut := TBar.Create;']],
      ['given an owner', ['Item := TBar.Create(Self);']],
      ['given a parent control', ['Item := TBar.Create(Form);', 'Item.Parent := Form;']],
      ['a thread that frees itself', ['Item := TBar.Create(True);', 'Item.FreeOnTerminate := True;']],
      ['only in a comment', ['// Item := TBar.Create;']],
    ])('accepts an object that is %s', (_, body) => {
      expect(linesFlagged(rule, inProc('var Item: TBar;', ...body))).toEqual([]);
    });

    it('accepts interface references', () => {
      expect(linesFlagged(rule, inProc('var Item: IBar;', 'Item := TBar.Create;'))).toEqual([]);
      expect(linesFlagged(rule, inProc('', 'var Item: IBar := TBar.Create;'))).toEqual([]);
    });

    it('accepts records from the RTL, this unit and a used unit', () => {
      expect(linesFlagged(rule, inProc('', 'F := TFormatSettings.Create;'))).toEqual([]);
      expect(linesFlagged(rule, `type\n  TBar = record\n  end;\n${inProc('', 'F := TBar.Create(1);')}`)).toEqual([]);
      expect(linesFlagged(rule, `uses Helpers;\n${inProc('', 'F := TSpan.Create(1);')}`)).toEqual([]);
    });

    it('accepts a finally that is far away, or that encloses the creation', () => {
      const work = Array(40).fill('Work;');
      expect(linesFlagged(rule, inProc('', 'Item := TBar.Create;', 'try', ...work, 'finally', 'Item.Free;', 'end;'))).toEqual([]);
      expect(
        linesFlagged(rule, inProc('', 'Item := nil;', 'try', 'Item := TBar.Create;', 'finally', 'Item.Free;', 'end;'))
      ).toEqual([]);
    });

    it.each([
      ['only passed to a call that uses it', ['Item := TBar.Create;', 'Print(Item);']],
      ['wrapped by another local object', ['Item := TBar.Create;', 'Reader := TReader.Create(Item);']],
      ['used as an index', ['Item := TBar.Create;', 'Other.Child := Map[Item];']],
      ['read, not stored', ['Item := TBar.Create;', 'FItems.Add(Item.Name);']],
      ['replaced before it is stored', ['Item := TBar.Create;', 'Item := TBaz.Create;', 'FItems.Add(Item);']],
      ['freed without a try', ['Item := TBar.Create;', 'Work;', 'Item.Free;']],
    ])('still flags an object that is %s', (_, body) => {
      expect(linesFlagged(rule, inProc('var Item: TBar;', ...body))[0]).toBe(4);
    });
  });

  describe('fields', () => {
    const inClass = (create: string[], destroy: string[]) =>
      [...create, 'begin', '  FList := TStringList.Create;', 'end;', ...destroy].join('\n');
    const constructorOf = (cls: string) => [`constructor ${cls}.Create;`];
    const destructorWith = (...body: string[]) => ['destructor TFoo.Destroy;', 'begin', ...body, '  inherited;', 'end;'];

    it.each(['FList.Free;', 'flist.free;', 'FreeAndNil(FList);', 'FreeAndNil(Self.FList);', 'FList.DisposeOf;'])(
      'accepts a field the destructor releases with %s',
      (release) => {
        expect(linesFlagged(rule, inClass(constructorOf('TFoo'), destructorWith(release)))).toEqual([]);
      }
    );

    it('accepts a field freed in an OnDestroy handler', () => {
      const destroy = ['procedure TForm1.FormDestroy(Sender: TObject);', 'begin', '  FList.Free;', 'end;'];
      expect(linesFlagged(rule, inClass(['procedure TForm1.FormCreate(Sender: TObject);'], destroy))).toEqual([]);
    });

    it('accepts a field freed in a method the destructor calls', () => {
      const destroy = [...destructorWith('Clear;'), 'procedure TFoo.Clear;', 'begin', '  FreeAndNil(FList);', 'end;'];
      expect(linesFlagged(rule, inClass(constructorOf('TFoo'), destroy))).toEqual([]);
    });

    it('accepts a unit variable freed in the finalization section', () => {
      const source = 'procedure Init;\nbegin\n  GList := TStringList.Create;\nend;\n';
      expect(linesFlagged(rule, source)).toEqual([3]);
      expect(linesFlagged(rule, `${source}initialization\nfinalization\n  GList.Free;\nend.`)).toEqual([]);
    });

    it('matches generic classes', () => {
      const destroy = ['destructor TBox<T>.Destroy;', 'begin', '  FList.Free;', 'end;'];
      expect(linesFlagged(rule, inClass(constructorOf('TBox<T>'), destroy))).toEqual([]);
    });

    it('still flags a field that is not freed, or only in a comment or another class', () => {
      expect(linesFlagged(rule, inClass(constructorOf('TFoo'), []))).toEqual([3]);
      expect(linesFlagged(rule, inClass(constructorOf('TFoo'), destructorWith('FOther.Free; // FList.Free;')))).toEqual([3]);
      expect(linesFlagged(rule, inClass(constructorOf('TBar'), destructorWith('FList.Free;')))).toEqual([3]);
    });

    it('still flags a local variable that hides the field', () => {
      const create = ['procedure TFoo.Load;', 'var', '  FList: TStringList;'];
      expect(linesFlagged(rule, inClass(create, destructorWith('FList.Free;')))).toEqual([5]);
    });
  });
});

describe('sqlInjection', () => {
  it.each([
    "Query.SQL.Text := 'SELECT * FROM T WHERE N = ' + Edit1.Text;",
    "Query.SQL.Add('WHERE N = ' + Name);",
    "Cmd.CommandText := Prefix + ' WHERE 1 = 1';",
  ])('flags %s', (line) => {
    expect(linesFlagged('sqlInjection', line)).toEqual([1]);
  });

  it.each([
    "Query.SQL.Text := 'SELECT * FROM T WHERE N = :N';",
    "Label1.Caption := 'Hello ' + Name;",
  ])('accepts %s', (line) => {
    expect(linesFlagged('sqlInjection', line)).toEqual([]);
  });
});

describe('hardcodedSecrets', () => {
  it.each([
    "DBPassword := 'example';",
    "FApiKey := 'example';",
    "Conn := 'Server=x;Password=example;';",
  ])('flags %s', (line) => {
    expect(linesFlagged('hardcodedSecrets', line)).toEqual([1]);
  });

  it.each(['DBPassword := ReadPassword;', "DBPassword := '';", "// DBPassword := 'example';"])('accepts %s', (line) => {
    expect(linesFlagged('hardcodedSecrets', line)).toEqual([]);
  });

  it.each(["  DB_PASSWORD = 'example';", "const API_KEY: string = 'example';", "procedure P(Password: string = 'example');"])(
    'flags the declaration %s',
    (line) => {
      expect(linesFlagged('hardcodedSecrets', line)).toEqual([1]);
    }
  );

  it.each([
    'if Password = ConfirmPassword then',
    "  SInvalidPassword = 'Wrong password';",
    "  PasswordLabel = 'Password';",
    "{ DBPassword := 'example'; }",
  ])('does not flag %s', (line) => {
    expect(linesFlagged('hardcodedSecrets', line)).toEqual([]);
  });

  it.each([
    "Options.APIKeyHeaderName := 'X-API-Key';",
    "Password := '***';",
    "Conn := 'Server=x;Password=%s;';",
    "Sql := 'UPDATE u SET password = :pwd WHERE id = 1';",
    "Log := 'user=x&password=***&page=2';",
  ])('does not flag the name or placeholder in %s', (line) => {
    expect(linesFlagged('hardcodedSecrets', line)).toEqual([]);
  });
});

describe('tooManyParameters', () => {
  it('flags more than five, counting grouped names separately', () => {
    expect(linesFlagged('tooManyParameters', 'procedure P(A, B, C: Integer; const D, E: string);')).toEqual([]);
    const [finding] = runRule('tooManyParameters', 'procedure P(A, B, C: Integer; const D, E, F: string);');
    expect(finding.message).toContain('Routine header has 6 parameters');
  });

  it('reads headers that span lines, and class methods', () => {
    const source = 'x;\n\nclass procedure TFoo.P(A, B, C: Integer; // first; half\n  D, E, F: Integer);';
    expect(linesFlagged('tooManyParameters', source)).toEqual([3]);
  });
});

describe('commentedOutCode', () => {
  it('flags a block of two or more lines once, at its start', () => {
    expect(linesFlagged('commentedOutCode', 'x;\n// begin\n// Foo := 1;\n// if A then\ny;')).toEqual([2]);
  });

  it('flags a block that runs to the end of the file', () => {
    expect(linesFlagged('commentedOutCode', '// begin\n// Foo := 1;')).toEqual([1]);
  });

  it('accepts a single line and ordinary prose', () => {
    expect(linesFlagged('commentedOutCode', '// Foo := 1;\nx;\n// Loads the order\n// and saves it.')).toEqual([]);
  });
});

describe('redundantBooleanComparison', () => {
  it.each([
    ['if A = True then', 'if Expression then'],
    ['if A <> False then', 'if Expression then'],
    ['if A = False then', 'if not Expression then'],
    ['if Check(A) <> True then', 'if not Expression then'],
  ])('flags %s', (line, suggestion) => {
    const [finding] = runRule('redundantBooleanComparison', line);
    expect(finding.message).toContain(`'${suggestion}'`);
  });

  it.each(['if A then', 'A := True;', '// if A = True then'])('accepts %s', (line) => {
    expect(linesFlagged('redundantBooleanComparison', line)).toEqual([]);
  });

  it.each(['procedure P(A: Boolean = False; B: Boolean = True);', '  DebugMode = True;', '  Posix = {$IFDEF X} False {$ELSE} True {$ENDIF};', 'const A = True; B = False;', 'var A: Boolean = True;'])(
    'accepts the declaration %s',
    (line) => {
      expect(linesFlagged('redundantBooleanComparison', line)).toEqual([]);
    }
  );

  it('still flags a comparison in an assignment', () => {
    expect(linesFlagged('redundantBooleanComparison', 'Ok := A = True;')).toEqual([1]);
  });
});

describe('every built-in rule', () => {
  // One snippet that triggers each rule, so a new rule without one fails here.
  const triggers: Record<string, string> = {
    unusedUses: 'interface\nuses Helpers;',
    longMethod: proc(...Array(60).fill('Work;')),
    emptyExceptFinally: 'except\nend;',
    todoComment: '// TODO',
    deepNesting: proc('begin begin begin begin', 'end end end end;'),
    deadCodeAfterExit: 'Exit;\nWork;',
    longLine: 'x'.repeat(121),
    resourceLeakMissingTryFinally: proc('List := TStringList.Create;'),
    sqlInjection: "Q.SQL.Text := 'SELECT ' + Name;",
    hardcodedSecrets: "Password := 'example';",
    tooManyParameters: 'procedure P(A, B, C, D, E, F: Integer);',
    commentedOutCode: '// begin\n// Foo := 1;',
    redundantBooleanComparison: 'if A = True then',
  };

  it.each(BUILTIN_RULES.map((r) => [r.id, r] as const))('%s fires, and can be disabled', (id, rule) => {
    const findings = runRule(id, triggers[id]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ ruleId: id, category: rule.category, severity: rule.defaultSeverity });
    expect(runRule(id, triggers[id], { disabledRules: [id] })).toEqual([]);
  });
});
