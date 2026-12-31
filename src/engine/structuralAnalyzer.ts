import { ParsedUnit, RoutineInfo, UsesEntry, CommentInfo } from './model';

/**
 * Builds a lightweight structural model of a Pascal/Delphi source file.
 *
 * This is intentionally NOT a full recursive-descent AST parser. It is a
 * single-pass, line-oriented scanner that is resilient to any Delphi
 * version and any construct it doesn't fully understand (generics,
 * anonymous methods, attributes, etc.) because it never tries to build a
 * complete grammar tree — it only extracts the handful of structural facts
 * the rule engine needs: uses-clause entries, routine boundaries, and
 * comments. Unrecognized syntax is simply left alone rather than causing a
 * parse failure, which matters for a tool meant to work across any Delphi
 * version and any real-world (imperfect) codebase.
 */
export function analyzeStructure(filePath: string, source: string): ParsedUnit {
  const rawLines = source.split(/\r\n|\r|\n/);
  const { cleanLines, uncommentedLines } = cleanSource(rawLines);

  const unit: ParsedUnit = {
    filePath,
    lines: rawLines,
    cleanLines,
    uncommentedLines,
    unitName: extractUnitName(rawLines),
    usesClauseUnits: extractUsesClauses(cleanLines),
    routines: extractRoutines(cleanLines),
    comments: extractComments(rawLines),
  };

  return unit;
}

function extractUnitName(lines: string[]): string | undefined {
  for (const line of lines.slice(0, 5)) {
    const m = line.match(/^\s*(unit|program|package|library)\s+([A-Za-z_][\w.]*)\s*;/i);
    if (m) return m[2];
  }
  return undefined;
}

/**
 * Returns copies of the lines with comments blanked out (replaced with
 * spaces of the same length), with and without string literals, so
 * downstream regex scans never misfire on text that merely *looks* like
 * code inside a string or a comment. Line length and column positions are
 * preserved.
 */
export function cleanSource(rawLines: string[]): { cleanLines: string[]; uncommentedLines: string[] } {
  const cleanLines: string[] = [];
  const uncommentedLines: string[] = [];
  let inBlockComment = false;
  let blockCommentChar: '{' | '(*' | null = null;

  for (let raw of rawLines) {
    let out = '';
    let withStrings = '';
    let i = 0;
    let inString = false;

    while (i < raw.length) {
      const ch = raw[i];
      const two = raw.substr(i, 2);

      if (inBlockComment) {
        if (blockCommentChar === '{' && ch === '}') {
          inBlockComment = false;
          blockCommentChar = null;
          out += ' ';
          i += 1;
          continue;
        }
        if (blockCommentChar === '(*' && two === '*)') {
          inBlockComment = false;
          blockCommentChar = null;
          out += '  ';
          i += 2;
          continue;
        }
        out += ' ';
        i += 1;
        continue;
      }

      if (inString) {
        withStrings += ' '.repeat(out.length - withStrings.length) + ch;
        out += ' ';
        if (ch === "'") inString = false;
        i += 1;
        continue;
      }

      if (ch === "'") {
        inString = true;
        withStrings += ' '.repeat(out.length - withStrings.length) + ch;
        out += ' ';
        i += 1;
        continue;
      }

      if (ch === '{') {
        inBlockComment = true;
        blockCommentChar = '{';
        out += ' ';
        i += 1;
        continue;
      }

      if (two === '(*') {
        inBlockComment = true;
        blockCommentChar = '(*';
        out += '  ';
        i += 2;
        continue;
      }

      if (two === '//') {
        out += ' '.repeat(raw.length - i);
        i = raw.length;
        continue;
      }

      withStrings += ' '.repeat(out.length - withStrings.length) + ch;
      out += ch;
      i += 1;
    }

    cleanLines.push(out);
    uncommentedLines.push(withStrings.padEnd(raw.length));
  }

  return { cleanLines, uncommentedLines };
}

function extractUsesClauses(cleanLines: string[]): UsesEntry[] {
  const entries: UsesEntry[] = [];
  let section: 'interface' | 'implementation' | 'program' = 'program';
  let collecting = false;
  let buffer = '';
  let startLine = 0;

  for (let idx = 0; idx < cleanLines.length; idx++) {
    const line = cleanLines[idx];
    const trimmed = line.trim();

    if (/^\s*interface\s*$/i.test(trimmed)) section = 'interface';
    else if (/^\s*implementation\s*$/i.test(trimmed)) section = 'implementation';

    if (!collecting) {
      const startMatch = line.match(/^\s*uses\b/i);
      if (startMatch) {
        collecting = true;
        buffer = line.slice(line.toLowerCase().indexOf('uses') + 4);
        startLine = idx + 1;
        if (buffer.includes(';')) {
          collecting = false;
          buffer = buffer.slice(0, buffer.indexOf(';'));
          pushUsesEntries(entries, buffer, startLine, section);
        }
      }
      continue;
    }

    if (collecting) {
      if (line.includes(';')) {
        buffer += ' ' + line.slice(0, line.indexOf(';'));
        collecting = false;
        pushUsesEntries(entries, buffer, startLine, section);
      } else {
        buffer += ' ' + line;
      }
    }
  }

  return entries;
}

function pushUsesEntries(
  entries: UsesEntry[],
  buffer: string,
  line: number,
  section: 'interface' | 'implementation' | 'program'
) {
  const names = buffer
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    // drop the `in 'File.pas'` suffix some uses entries carry
    .map((s) => s.split(/\bin\b/i)[0].trim());

  for (const name of names) {
    if (/^[A-Za-z_][\w.]*$/.test(name)) {
      entries.push({ name, line, section });
    }
  }
}

const ROUTINE_START = /^\s*(?:class\s+)?(?:procedure|function|constructor|destructor)\s/i;
const ROUTINE_HEADER =
  /^\s*(?:class\s+)?(procedure|function|constructor|destructor)\s+([A-Za-z_]\w*(?:<[^>]*>)?(?:\.[A-Za-z_]\w*(?:<[^>]*>)?)*)\s*(?:\([^)]*\))?\s*(?::\s*[\w.<>,[\]\s]*?)?\s*;/i;
const METHOD_IMPLEMENTATION =
  /^\s*(?:class\s+)?(?:procedure|function|constructor|destructor)\s+[A-Za-z_]\w*(?:<[^>]*>)?\.[A-Za-z_]/i;
const MAX_HEADER_LINES = 40;
const MAX_ROUTINE_NESTING = 20;

/** Starts of type bodies that close with their own `end`, excluding forward declarations. */
const TYPE_BODY =
  /=\s*(?:packed\s+)?(?:record|object|dispinterface|interface(?!\s*;)|class(?!\s*(?:\([^)]*\))?\s*;|\s+of\b))\b|(?::|\bof)\s*(?:packed\s+)?record\b(?!\s*[>,;)])/gi;

interface RoutineHeader {
  kind: RoutineInfo['kind'];
  fullName: string;
  endLine: number;     // index of the line holding the header's closing `;`
  hasNoBody: boolean;  // `forward` or `external`
}

function matchRoutineHeader(cleanLines: string[], idx: number): RoutineHeader | undefined {
  if (!ROUTINE_START.test(cleanLines[idx])) return undefined;
  const text = cleanLines.slice(idx, idx + MAX_HEADER_LINES).join('\n');
  const m = ROUTINE_HEADER.exec(text);
  if (!m) return undefined;
  return {
    kind: m[1].toLowerCase() as RoutineInfo['kind'],
    fullName: m[2],
    endLine: idx + m[0].split('\n').length - 1,
    hasNoBody: /^\s*(?:\w+\s*;\s*)*(?:forward|external)\b/i.test(text.slice(m[0].length)),
  };
}

/** Finds every routine that has a body, including nested routines and class methods. */
function extractRoutines(cleanLines: string[]): RoutineInfo[] {
  const routines: RoutineInfo[] = [];

  // Routines in a unit's interface section are declarations only.
  let idx = 0;
  if (cleanLines.some((l) => /^\s*interface\s*$/i.test(l))) {
    idx = cleanLines.findIndex((l) => /^\s*implementation\b/i.test(l));
    if (idx === -1) return routines;
  }

  let typeDepth = 0;
  while (idx < cleanLines.length) {
    const header = matchRoutineHeader(cleanLines, idx);
    // A qualified name or an unindented header is not a class member, so it
    // also ends a type body that looks open because `{$IFDEF}` branches each
    // start one.
    if (header && (typeDepth === 0 || header.fullName.includes('.') || /^\S/.test(cleanLines[idx]))) {
      typeDepth = 0;
      idx = readRoutine(cleanLines, idx, header, routines, 0);
      continue;
    }
    typeDepth = nextTypeDepth(typeDepth, cleanLines[idx]);
    idx++;
  }

  return routines.sort((a, b) => a.startLine - b.startLine);
}

function nextTypeDepth(depth: number, line: string): number {
  const opens = (line.match(TYPE_BODY) || []).length;
  if (depth === 0 && opens === 0) return 0;
  return Math.max(0, depth + opens - (line.match(/\bend\b/gi) || []).length);
}

/**
 * Reads the routine whose header is at `idx`, adding it and any routines
 * nested in its declarations to `routines`. Returns the index to resume at.
 */
function readRoutine(
  cleanLines: string[],
  idx: number,
  header: RoutineHeader,
  routines: RoutineInfo[],
  nesting: number
): number {
  let i = header.endLine + 1;
  if (header.hasNoBody || nesting > MAX_ROUTINE_NESTING) return i;

  let typeDepth = 0;
  while (i < cleanLines.length) {
    const line = cleanLines[i];

    if (typeDepth === 0) {
      if (/^\s*(begin|asm)\b/i.test(line)) {
        const bodyEnd = findMatchingEnd(cleanLines, i);
        if (bodyEnd === -1) return i + 1;
        const [first, ...rest] = header.fullName.split('.');
        routines.push({
          name: rest.length > 0 ? rest.join('.') : first,
          kind: header.kind,
          className: rest.length > 0 ? first : undefined,
          startLine: idx + 1,
          bodyStartLine: i + 1,
          bodyEndLine: bodyEnd + 1,
          bodyLineCount: bodyEnd - i + 1,
        });
        return bodyEnd + 1;
      }
      if (/^\s*(end|implementation|initialization|finalization)\b/i.test(line)) return i;
    }

    const inner = matchRoutineHeader(cleanLines, i);
    if (inner?.fullName.includes('.')) return i; // the next method; this one had no body
    if (inner && typeDepth === 0) {
      i = readRoutine(cleanLines, i, inner, routines, nesting + 1);
      continue;
    }

    typeDepth = nextTypeDepth(typeDepth, line);
    i++;
  }
  return i;
}

/**
 * Given the index of a line containing an opening `begin`, finds the index
 * of the line containing its matching `end` by tracking a simple
 * begin/end (and case/end, try/end, record/end) nesting depth. This is a
 * heuristic, not a real parser, but is reliable for well-formed Delphi
 * source across all language versions since begin/end nesting rules
 * haven't changed.
 */
function findMatchingEnd(cleanLines: string[], startIdx: number): number {
  let depth = 0;
  const opens = /\b(begin|case|try|record|asm)\b/gi;
  const closes = /\bend\b/gi;

  for (let i = startIdx; i < cleanLines.length; i++) {
    const line = cleanLines[i];
    // Reaching the next method means the blocks don't balance, typically
    // because `{$IFDEF}` branches each contain a `begin`.
    if (i > startIdx && METHOD_IMPLEMENTATION.test(line)) return -1;
    let openCount = (line.match(opens) || []).length;
    // `record ... end` where record has no separate `case` — still balances.
    let closeCount = (line.match(closes) || []).length;

    depth += openCount;
    depth -= closeCount;

    if (depth <= 0 && i >= startIdx) {
      return i;
    }
    if (i - startIdx > 5000) break; // safety guard
  }
  return -1;
}

function extractComments(rawLines: string[]): CommentInfo[] {
  const comments: CommentInfo[] = [];
  let inBlock = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const line = rawLines[idx];

    const lineCommentIdx = findLineCommentStart(line);
    if (lineCommentIdx !== -1) {
      comments.push({
        text: line.slice(lineCommentIdx + 2).trim(),
        line: idx + 1,
        column: lineCommentIdx + 1,
      });
    }

    const braceIdx = line.indexOf('{');
    if (braceIdx !== -1 && !inBlock) {
      const closeIdx = line.indexOf('}', braceIdx);
      const text = closeIdx !== -1 ? line.slice(braceIdx + 1, closeIdx) : line.slice(braceIdx + 1);
      comments.push({ text: text.trim(), line: idx + 1, column: braceIdx + 1 });
      if (closeIdx === -1) inBlock = true;
    } else if (inBlock) {
      const closeIdx = line.indexOf('}');
      if (closeIdx !== -1) inBlock = false;
    }
  }

  return comments;
}

function findLineCommentStart(line: string): number {
  let inString = false;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === "'") inString = !inString;
    if (!inString && line[i] === '/' && line[i + 1] === '/') return i;
  }
  return -1;
}
