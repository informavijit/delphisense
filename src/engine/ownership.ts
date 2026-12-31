import { ParsedUnit, RoutineInfo } from './model';

/**
 * Heuristics for who is responsible for freeing an object. All text passed in
 * here has strings and comments already blanked out.
 */

/** Calls that store the object they are given, by the name of the method. */
const STORES_ARGUMENT =
  /(?:^|[a-z0-9_])(?:Add|Insert|Append|Push|Enqueue|Register|Attach|Put|Set)(?:[A-Z_]\w*)?$|^(?:add|insert|append|push|enqueue|put)$/i;

/** DelphiMVCFramework calls that free the object they send. */
const FREES_ARGUMENT = /^(?:Render|Ok|\w+Response)$/i;

export function routineBody(unit: ParsedUnit, routine: RoutineInfo): string {
  return unit.cleanLines.slice(routine.bodyStartLine - 1, routine.bodyEndLine).join('\n');
}

/** Lower-cased names released with Free, DisposeOf or FreeAndNil. */
function releasedNames(text: string): Set<string> {
  const release = /\b([A-Za-z_]\w*)\s*\.\s*(?:Free|DisposeOf)\b|\bFreeAndNil\s*\(\s*(?:Self\s*\.\s*)?([A-Za-z_]\w*)\s*\)/gi;
  return new Set([...text.matchAll(release)].map((m) => (m[1] ?? m[2]).toLowerCase()));
}

/** Lower-cased class a method belongs to, without type parameters; empty for a plain routine. */
function ownerClass(routine: RoutineInfo): string {
  if (!routine.className) return '';
  return [routine.className, ...routine.name.split('.').slice(0, -1)]
    .join('.')
    .replace(/<[^>]*>/g, '')
    .toLowerCase();
}

/**
 * True when a field or unit variable is released by another method of the same
 * class, another plain routine for a unit variable, or the finalization section.
 * Its life isn't tied to the routine that creates it, so try..finally there
 * would be wrong.
 */
export function isReleasedElsewhere(unit: ParsedUnit, routine: RoutineInfo, name: string): boolean {
  if (declaresName(unit, routine, name)) return false;
  const key = name.toLowerCase();
  const owner = ownerClass(routine);

  const finalization = unit.cleanLines.findIndex((l) => /^\s*finalization\b/i.test(l));
  if (finalization !== -1 && releasedNames(unit.cleanLines.slice(finalization).join('\n')).has(key)) return true;

  return unit.routines.some(
    (other) =>
      other !== routine &&
      ownerClass(other) === owner &&
      !declaresName(unit, other, name) &&
      releasedNames(routineBody(unit, other)).has(key)
  );
}

/** True when `name` is released after `from`, inside any `finally` block of the routine. */
export function isFreedInFinally(body: string, name: string, from: number): boolean {
  const stack: { inFinally: boolean }[] = [];
  let finallyStart = -1;
  let open = 0; // how many enclosing blocks are in their finally part

  for (const m of body.matchAll(/\b(begin|case|try|record|asm|finally|end)\b/gi)) {
    const word = m[1].toLowerCase();
    if (word === 'finally') {
      const block = stack[stack.length - 1];
      if (block && !block.inFinally) {
        block.inFinally = true;
        if (open++ === 0) finallyStart = m.index;
      }
    } else if (word === 'end') {
      if (stack.pop()?.inFinally && --open === 0) {
        if (m.index > from && releasedNames(body.slice(Math.max(from, finallyStart), m.index)).has(name.toLowerCase())) return true;
      }
    } else {
      stack.push({ inFinally: false });
    }
  }
  return false;
}

/**
 * True when the object in `name` is handed to something that keeps it after
 * `from`: returned, assigned to another variable or property, or passed to a
 * method that stores its argument, such as `List.Add`. Passing it to any other
 * call doesn't count, because most calls only use the object.
 */
export function isHandedOver(body: string, name: string, from: number): boolean {
  let text = body.slice(from);

  // Stop where the variable gets a new object, unless that is another branch.
  for (const m of text.matchAll(new RegExp(`\\b${name}\\s*:=`, 'gi'))) {
    const between = text.slice(0, m.index);
    if (/\belse\b|^\s*[\w.', ]+:(?!=)/im.test(between)) continue;
    text = between;
    break;
  }

  // A visual control is freed by its parent, and a thread can free itself.
  if (new RegExp(`\\b${name}\\s*\\.\\s*(?:Parent\\s*:=|FreeOnTerminate\\s*:=\\s*True\\b)|\\braise\\s+${name}\\b`, 'i').test(text)) return true;

  for (const m of text.matchAll(new RegExp(`(?<![\\w.])${name}\\b(?=\\s*(?:[;,)\\]]|as\\b|end\\b|else\\b))`, 'gi'))) {
    if (isStoredAt(text, m.index)) return true;
  }
  return false;
}

/** Looks outwards from a whole expression at `index` to see what receives it. */
function isStoredAt(text: string, index: number): boolean {
  let i = index;
  let wrapped = false; // passed to a constructor, so it must live as long as the new object
  for (;;) {
    const before = text.slice(0, i).trimEnd();
    if (before.endsWith(':=')) return !wrapped || /(?:\bResult|\.\s*\w+|\bF[A-Z]\w*)\s*:=$/.test(before);
    if (!/[(,[]$/.test(before)) return false;

    // Find the bracket that encloses this argument.
    let depth = 0;
    let open = before.length - 1;
    for (; open >= 0; open--) {
      const ch = before[open];
      if (ch === ')' || ch === ']') depth++;
      else if (ch === '(' || ch === '[') {
        if (depth === 0) break;
        depth--;
      } else if (ch === ';' && depth === 0) return false;
    }
    if (open < 0) return false;

    const head = before.slice(0, open).trimEnd();
    if (before[open] === '[') {
      if (/:=$|\+$/.test(head)) return true; // List := List + [Item]
      if (/[\w)\]]$/.test(head)) return false; // an index
      i = open;
      continue;
    }

    const call = /((?:\w+(?:<[^<>()]*>)?\s*\.\s*)*)(\w+)(?:<[^<>()]*>)?$/.exec(head);
    if (!call) {
      i = open; // plain parentheses
      continue;
    }
    if (/^T[A-Z]\w*$/.test(call[2]) && call[1] === '') {
      i = call.index; // a cast such as TObject(Item)
      continue;
    }
    if (/^Create$/i.test(call[2])) {
      wrapped = true;
      i = call.index;
      continue;
    }
    return /^Exit$/i.test(call[2]) || FREES_ARGUMENT.test(call[2]) || STORES_ARGUMENT.test(call[2]);
  }
}

/** The declarations that belong to a routine: its header and everything before its `begin`. */
function routineDeclarations(unit: ParsedUnit, routine: RoutineInfo): string {
  return unit.cleanLines.slice(routine.startLine - 1, routine.bodyStartLine - 1).join('\n');
}

/** True when the routine has its own variable or parameter of this name, which hides a field. */
function declaresName(unit: ParsedUnit, routine: RoutineInfo, name: string): boolean {
  return (
    new RegExp(`\\b${name}\\b`, 'i').test(routineDeclarations(unit, routine)) ||
    new RegExp(`\\bvar\\s+${name}\\b`, 'i').test(routineBody(unit, routine))
  );
}

/** True for a `var` or `out` parameter, which passes the object back to the caller. */
export function isOutputParameter(unit: ParsedUnit, routine: RoutineInfo, name: string): boolean {
  const parameter = `[(;]\\s*(?:var|out)\\s+(?:\\w+\\s*,\\s*)*${name}\\b[^;)]*[;)]`;
  const header = routineDeclarations(unit, routine).split(/\n\s*(?:var|const|type)\b/i)[0];
  return (
    new RegExp(parameter, 'i').test(header) ||
    // the same in an anonymous method
    new RegExp(`\\b(?:procedure|function)\\s*(?=\\()[^)]*?${parameter}`, 'i').test(routineBody(unit, routine))
  );
}

/** True when the variable or field is declared with an interface type, so it is reference counted. */
export function isInterfaceVariable(unit: ParsedUnit, routine: RoutineInfo, name: string): boolean {
  const declaration = new RegExp(`\\b${name}\\s*(?:,[\\w\\s,]*)?:\\s*(?:\\w+\\.)*(\\w+)`, 'i');
  const type =
    declaration.exec(routineDeclarations(unit, routine)) ??
    new RegExp(`\\bvar\\s+${name}\\s*:\\s*(?:\\w+\\.)*(\\w+)`, 'i').exec(routineBody(unit, routine)) ??
    (declaresName(unit, routine, name) ? null : declaration.exec(unit.cleanLines.join('\n')));
  return type !== null && /^I[A-Z]/.test(type[1]);
}
