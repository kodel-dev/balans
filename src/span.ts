export interface SourceSpan {
  line: number;
  col: number;
  endLine: number;
  endCol: number;
}

/** Columns are 1-indexed UTF-16 offsets; the end is exclusive. */
export function span(line: number, col: number, endLine = line, endCol = col): SourceSpan {
  return { line, col, endLine, endCol };
}

export function mergeSpans(first: SourceSpan, last: SourceSpan): SourceSpan {
  return span(first.line, first.col, last.endLine, last.endCol);
}

export function normalizeSource(source: string): string {
  return source.replace(/\r\n/g, "\n");
}
