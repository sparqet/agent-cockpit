import { open, stat } from 'node:fs/promises';

const CHUNK = 4 * 1024 * 1024;
const NEWLINE = 10;

/**
 * Reads the complete lines appended to a file since `from`, without loading the file in memory.
 * Returns the offset of the first byte not consumed yet (a line still being written is left alone).
 */
export async function readLines(
  path: string,
  from: number,
  onLine: (line: Buffer) => void,
  to = Number.POSITIVE_INFINITY,
): Promise<number> {
  const file = await open(path, 'r');
  try {
    let position = from;
    let consumed = from;
    let pending: Buffer[] = [];
    while (position < to) {
      const chunk = Buffer.allocUnsafe(Math.min(CHUNK, to - position));
      const { bytesRead } = await file.read(chunk, 0, chunk.length, position);
      if (bytesRead === 0) break;
      const data = chunk.subarray(0, bytesRead);
      let start = 0;
      for (let end = data.indexOf(NEWLINE); end !== -1; end = data.indexOf(NEWLINE, start)) {
        const tail = data.subarray(start, end);
        onLine(pending.length > 0 ? Buffer.concat([...pending, tail]) : tail);
        pending = [];
        start = end + 1;
        consumed = position + start;
      }
      if (start < bytesRead) pending.push(data.subarray(start));
      position += bytesRead;
    }
    return consumed;
  } finally {
    await file.close();
  }
}

/** Reads the lines of the last `bytes` bytes that end at `before` (the end of the file by default). */
export async function readTail(
  path: string,
  bytes: number,
  before?: number,
): Promise<{ lines: Buffer[]; start: number }> {
  const end = before ?? (await stat(path)).size;
  const from = Math.max(0, end - bytes);
  const lines: Buffer[] = [];
  await readLines(path, from, (line) => lines.push(line), end);
  if (from === 0) return { lines, start: 0 };
  const partial = lines.shift();
  return { lines, start: from + (partial ? partial.length + 1 : 0) };
}

export function parseLine(line: Buffer): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line.toString('utf8'));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Parses lines, leaving out the unreadable ones. */
export function parseLines(lines: Buffer[]): Record<string, unknown>[] {
  return lines.map(parseLine).filter((entry) => entry !== undefined);
}
