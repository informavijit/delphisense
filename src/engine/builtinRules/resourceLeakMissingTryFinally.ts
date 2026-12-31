import { Rule, ParsedUnit, RoutineInfo, RuleContext, Finding, makeFinding } from '../model';

/**
 * Flags creation of disposable Delphi objects (e.g., `VarName := TStringList.Create`)
 * inside routines where no `try ... finally ... Free` protection block is present.
 * Memory leaks from missing `try ... finally` blocks are a common Delphi bug.
 * Fields that the class frees when it is destroyed are not leaks, so they are skipped.
 */
export const resourceLeakMissingTryFinallyRule: Rule = {
  id: 'resourceLeakMissingTryFinally',
  description: 'Creation of disposable object without try...finally protection block.',
  category: 'Bug',
  defaultSeverity: 'warning',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const lines = unit.lines;
    const freedOnDestroy = findFieldsFreedOnDestroy(unit);

    for (const routine of unit.routines) {
      const startIdx = routine.bodyStartLine - 1;
      const endIdx = routine.bodyEndLine - 1;

      for (let i = startIdx; i <= endIdx; i++) {
        const line = lines[i];
        // Match `VarName := TClassName.Create...`
        const createMatch = line.match(/\b([A-Za-z_]\w*)\s*:=\s*T[A-Z]\w*\.Create\b/i);
        if (!createMatch) continue;

        const varName = createMatch[1];
        // Skip common singletons or factory methods that shouldn't be freed immediately
        if (/^(Application|Screen|Printer|Self)$/i.test(varName)) continue;

        // A function that returns the object hands ownership to its caller
        if (/^Result$/i.test(varName)) continue;

        // A field lives as long as its object, so freeing it on destruction is enough
        if (
          freedOnDestroy.get(ownerClass(routine))?.has(varName.toLowerCase()) &&
          !declaresName(unit, routine, varName)
        ) {
          continue;
        }

        // Scan ahead within the routine to check if `try` appears shortly after
        let protectedByTry = false;
        let freedByFinally = false;

        for (let j = i + 1; j <= Math.min(i + 25, endIdx); j++) {
          const aheadLine = lines[j].trim();
          if (/^\btry\b/i.test(aheadLine)) {
            protectedByTry = true;
          }
          if (protectedByTry && (aheadLine.includes(`${varName}.Free`) || aheadLine.includes(`FreeAndNil(${varName})`))) {
            freedByFinally = true;
            break;
          }
          // If another routine boundary or end is reached
          if (/^\bend\b/i.test(aheadLine) && !protectedByTry) {
            break;
          }
        }

        if (!protectedByTry || !freedByFinally) {
          findings.push(
            makeFinding(
              this,
              this.defaultSeverity,
              `Object '${varName}' created via '.Create' on line ${i + 1} appears to lack a 'try ... finally ${varName}.Free; end' protection block.`,
              unit.filePath,
              i + 1
            )
          );
        }
      }
    }

    return findings;
  },
};

/** Lower-cased class a method belongs to, without type parameters; empty for a plain routine. */
function ownerClass(routine: RoutineInfo): string {
  if (!routine.className) return '';
  return [routine.className, ...routine.name.split('.').slice(0, -1)]
    .join('.')
    .replace(/<[^>]*>/g, '')
    .toLowerCase();
}

/**
 * Maps each class to the names freed in its destructor, `BeforeDestruction`,
 * or an OnDestroy handler such as `FormDestroy`.
 */
function findFieldsFreedOnDestroy(unit: ParsedUnit): Map<string, Set<string>> {
  const freed = new Map<string, Set<string>>();

  for (const routine of unit.routines) {
    const owner = ownerClass(routine);
    if (!owner) continue;
    if (routine.kind !== 'destructor' && !/(Destroy|BeforeDestruction)$/i.test(routine.name)) continue;

    const names = freed.get(owner) ?? new Set<string>();
    const body = unit.cleanLines.slice(routine.bodyStartLine - 1, routine.bodyEndLine).join('\n');
    const release = /\b([A-Za-z_]\w*)\s*\.\s*(?:Free|DisposeOf)\b|\bFreeAndNil\s*\(\s*(?:Self\s*\.\s*)?([A-Za-z_]\w*)\s*\)/gi;
    for (const m of body.matchAll(release)) names.add((m[1] ?? m[2]).toLowerCase());
    freed.set(owner, names);
  }

  return freed;
}

/** True when the routine has its own variable or parameter of this name, which hides the field. */
function declaresName(unit: ParsedUnit, routine: RoutineInfo, name: string): boolean {
  const declarations = unit.cleanLines.slice(routine.startLine - 1, routine.bodyStartLine - 1).join('\n');
  return new RegExp(`\\b${name}\\b`, 'i').test(declarations);
}
