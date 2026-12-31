import { Rule, ParsedUnit, RoutineInfo, RuleContext, Finding, makeFinding } from '../model';
import { extractValueTypes } from '../unitInterface';
import {
  isFreedInFinally,
  isHandedOver,
  isInterfaceVariable,
  isOutputParameter,
  isReleasedElsewhere,
  routineBody,
} from '../ownership';

/** `Name := TFoo.Create`, or `var Name: TBase := TFoo.Create` */
const CREATION = /(?:\bvar\s+([A-Za-z_]\w*)\s*(?::[^:;=]+)?|\b([A-Za-z_]\w*)[ \t]*):=[ \t]*(T[A-Z]\w*)\.Create\b/gi;

/** RTL records and dynamic arrays that have a `Create` but are never freed. */
const RTL_VALUE_TYPES = new Set(
  (
    'TFormatSettings TRttiContext TStopwatch TTimeSpan TGUID TValue TPoint TPointF TSmallPoint TRect TRectF TSize TSizeF ' +
    'TRegEx TURI THashMD5 THashSHA1 THashSHA2 THashBobJenkins TSpinLock TLightweightMREW TBytes TCharArray TStringDynArray TIntegerDynArray'
  )
    .toLowerCase()
    .split(' ')
);

/**
 * Flags creation of disposable Delphi objects (e.g., `VarName := TStringList.Create`)
 * inside routines where no `try ... finally ... Free` protection block is present.
 * Memory leaks from missing `try ... finally` blocks are a common Delphi bug.
 *
 * Objects that something else is responsible for are skipped: fields freed by
 * another method of their class, components with an owner, interface references, and
 * objects that are returned or stored elsewhere. Records are never freed.
 */
export const resourceLeakMissingTryFinallyRule: Rule = {
  id: 'resourceLeakMissingTryFinally',
  description: 'Creation of disposable object without try...finally protection block.',
  category: 'Bug',
  defaultSeverity: 'warning',

  check(unit: ParsedUnit, ctx: RuleContext): Finding[] {
    if (ctx.config.disabledRules.includes(this.id)) return [];
    const findings: Finding[] = [];
    const isValueType = createValueTypeCheck(unit, ctx);

    for (const routine of unit.routines) {
      const body = routineBody(unit, routine);
      let lastLine = 0;

      for (const match of body.matchAll(CREATION)) {
        const varName = match[1] ?? match[2];
        const typeName = match[3];
        const end = match.index + match[0].length;
        const line = routine.bodyStartLine + body.slice(0, end).split('\n').length - 1;
        if (line === lastLine) continue; // one finding per line

        // Skip common singletons or factory methods that shouldn't be freed immediately
        if (/^(Application|Screen|Printer|Self)$/i.test(varName)) continue;
        // A function that returns the object hands ownership to its caller
        if (/^Result$/i.test(varName)) continue;
        // `Other.Child := TFoo.Create` gives the object to Other
        const qualifier = /([\w)\]^]+)\s*\.\s*$/.exec(body.slice(0, match.index));
        if (qualifier && !/^Self$/i.test(qualifier[1])) continue;
        // A component is freed by its owner
        if (/^\s*\(\s*(Self|Application|Owner|AOwner)\s*[,)]/i.test(body.slice(end))) continue;

        if (isValueType(typeName)) continue;
        if (isInterfaceVariable(unit, routine, varName)) continue;
        if (isOutputParameter(unit, routine, varName)) continue;
        if (isReleasedElsewhere(unit, routine, varName)) continue;
        if (isFreedInFinally(body, varName, end) || hasTryThenFree(unit, routine, varName, line)) continue;
        if (isHandedOver(body, varName, end)) continue;

        lastLine = line;
        findings.push(
          makeFinding(
            this,
            this.defaultSeverity,
            `Object '${varName}' created via '.Create' on line ${line} appears to lack a 'try ... finally ${varName}.Free; end' protection block.`,
            unit.filePath,
            line
          )
        );
      }
    }

    return findings;
  },
};

/** Looks for a `try` shortly after the creation, followed by a release of the object. */
function hasTryThenFree(unit: ParsedUnit, routine: RoutineInfo, varName: string, line: number): boolean {
  const release = new RegExp(`\\b${varName}\\.Free\\b|\\bFreeAndNil\\(${varName}\\)`, 'i');
  let sawTry = false;

  for (let j = line; j <= Math.min(line + 24, routine.bodyEndLine - 1); j++) {
    const ahead = unit.cleanLines[j].trim();
    if (/^try\b/i.test(ahead)) sawTry = true;
    if (sawTry && release.test(ahead)) return true;
    if (!sawTry && /^end\b/i.test(ahead)) return false;
  }
  return false;
}

/** Records and dynamic arrays, declared in this unit, in a unit it uses, or in the RTL. */
function createValueTypeCheck(unit: ParsedUnit, ctx: RuleContext): (typeName: string) => boolean {
  let projectTypes: Set<string> | undefined;

  return (typeName) => {
    const key = typeName.toLowerCase();
    if (RTL_VALUE_TYPES.has(key)) return true;
    if (!projectTypes) {
      projectTypes = extractValueTypes(unit.cleanLines.join('\n'));
      for (const entry of unit.usesClauseUnits) {
        ctx.unitInterface?.(entry.name, unit.filePath)?.valueTypes.forEach((t) => projectTypes!.add(t));
      }
    }
    return projectTypes.has(key);
  };
}
