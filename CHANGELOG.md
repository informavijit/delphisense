# Changelog

## 1.0.4

Far fewer false warnings, and several problems that were missed before.

### Fewer false warnings

- `deadCodeAfterExit`: an `Exit`, `raise` or `Abort` on the line after `then`, `else`, `do` or a case label is no longer treated as unconditional.
- `resourceLeakMissingTryFinally`: skips objects that something else is responsible for, such as an owner, a list, the caller or another method of the class. Also skips records and interface references.
- `redundantBooleanComparison`: skips default parameters, constants and initial values.
- `unusedUses`: compares the file with what the listed unit declares. Units whose source isn't available, such as the RTL and most third-party units, are no longer reported.
- `hardcodedSecrets`: skips comparisons between variables, names such as `APIKeyHeaderName`, and placeholders such as `***` and `%s`.
- `todoComment`: skips `xxx` placeholders, and "hack" or "todo" in ordinary text.

### Problems now found

You may see more warnings from these checks than before.

- `longMethod`: class methods, routines whose header spans several lines, and routines that contain a nested routine.
- `tooManyParameters`: headers that span several lines, and class methods.
- `deepNesting`: nesting after a `try` block is counted correctly.
- `emptyExceptFinally`: `except end;` on one line.
- `hardcodedSecrets`: constants such as `DB_PASSWORD = '...'`.

### Other changes

- The README lists all 13 built-in checks and the on/off setting for each one.
- The Marketplace page links to the source repository.
- The rules have an automated test suite.

## 1.0.3

- Command titles no longer show "DelphiSense" twice in the Command Palette.

## 1.0.2

- Analyze Selected Lines counts only the selected lines in its report, and leaves out a last line where nothing is selected.

## 1.0.1

- New command: Analyze Selected Lines
- Six new rules: `resourceLeakMissingTryFinally`, `sqlInjection`, `hardcodedSecrets`, `tooManyParameters`, `commentedOutCode`, `redundantBooleanComparison`
- A setting to turn each rule on or off
- Line counts in the report

## 0.1.0 — Initial release

- Four commands: Analyze File / Folder / Project (.dpr, .dpk) / Workspace
- Built-in rules: unusedUses, longMethod, emptyExceptFinally, deadCodeAfterExit, deepNesting, todoComment, longLine
- Inline diagnostics (Problems panel + squiggles)
- Professional, self-contained HTML report with quality score, category breakdown, per-file summary, and detailed findings — downloadable via Save Report As
- Workspace-defined custom pattern rules via `.delphisense/rules.json`
