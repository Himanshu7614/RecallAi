import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Reads Cursor's local chat/composer history from workspace SQLite storage.
 *
 * Cursor stores all AI interactions in:
 *   macOS: ~/Library/Application Support/Cursor/User/workspaceStorage/<hash>/state.vscdb
 *
 * Key fields used:
 *   aiService.generations  → every prompt + type the user sent (most reliable)
 *   aiService.prompts      → full prompt text where available
 *
 * NOTE: Best-effort. Silently returns null if unavailable.
 */

function getCursorStorageBase(): string {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'Cursor', 'User', 'workspaceStorage');
    case 'win32':
      return path.join(process.env.APPDATA ?? os.homedir(), 'Cursor', 'User', 'workspaceStorage');
    default:
      return path.join(os.homedir(), '.config', 'Cursor', 'User', 'workspaceStorage');
  }
}

/**
 * Finds the workspaceStorage folder that belongs to the given workspace path.
 * VS Code/Cursor hashes the workspace URI to produce the folder name.
 * We can't easily recompute the hash, so we scan all folders and check
 * the `workspace.json` file inside each one.
 */
export function findWorkspaceStorageDir(workspacePath: string): string | undefined {
  const base = getCursorStorageBase();
  if (!fs.existsSync(base)) return undefined;

  const normalizedTarget = decodeURIComponent(workspacePath.replace(/\/$/, ''));

  // Also check parent folder — user may have opened a sub-folder of a workspace
  const parentPath = path.dirname(normalizedTarget);

  let bestMatch: string | undefined;
  let bestMatchTime = 0;

  try {
    const entries = fs.readdirSync(base);
    for (const entry of entries) {
      const entryDir = path.join(base, entry);
      const metaFile = path.join(entryDir, 'workspace.json');
      if (!fs.existsSync(metaFile)) continue;

      try {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8')) as { folder?: string; workspace?: string };
        const storedRaw = meta.folder ?? meta.workspace ?? '';
        const stored = decodeURIComponent(storedRaw.replace(/^file:\/\//, '').replace(/\/$/, ''));

        const isMatch =
          stored === normalizedTarget ||
          stored === parentPath ||
          normalizedTarget.startsWith(stored) ||
          stored.endsWith(normalizedTarget.split('/').slice(-2).join('/'));

        if (isMatch) {
          // Pick the most recently modified DB (most chat data)
          const dbPath = path.join(entryDir, 'state.vscdb');
          try {
            const mtime = fs.statSync(dbPath).mtimeMs;
            if (mtime > bestMatchTime) {
              bestMatchTime = mtime;
              bestMatch = entryDir;
            }
          } catch {
            if (!bestMatch) bestMatch = entryDir;
          }
        }
      } catch {
        // skip
      }
    }
  } catch {
    return undefined;
  }

  return bestMatch;
}

interface CursorGeneration {
  unixMs: number;
  generationUUID: string;
  type: string;
  textDescription?: string;
}

/**
 * Reads recent Cursor AI chat prompts from the workspace SQLite DB using
 * the built-in `sqlite3` CLI (available on macOS/Linux) as a fallback
 * when better-sqlite3 is not installed.
 */
export function readCursorChatHistory(workspacePath: string): string[] | null {
  const storageDir = findWorkspaceStorageDir(workspacePath);
  if (!storageDir) return null;

  const dbPath = path.join(storageDir, 'state.vscdb');
  if (!fs.existsSync(dbPath)) return null;

  // Strategy 1: better-sqlite3 (if installed)
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3');
    return _readWithBetterSqlite(new Database(dbPath, { readonly: true }));
  } catch {
    // not installed — fall through
  }

  // Strategy 2: sqlite3 CLI (ships with macOS)
  try {
    return _readWithSqliteCli(dbPath);
  } catch {
    return null;
  }
}

function _readWithBetterSqlite(db: { prepare: (s: string) => { all: () => Array<{value: string}> }; close: () => void }): string[] | null {
  try {
    const rows = db.prepare(
      `SELECT value FROM ItemTable WHERE key IN ('aiService.generations','aiService.prompts')`
    ).all() as Array<{ value: string }>;
    db.close();
    return _parseGenerations(rows.map(r => r.value));
  } catch {
    db.close();
    return null;
  }
}

function _readWithSqliteCli(dbPath: string): string[] | null {
  const { execSync } = require('child_process') as typeof import('child_process');

  const query = `SELECT value FROM ItemTable WHERE key IN ('aiService.generations','aiService.prompts');`;

  // Use a temp copy to avoid locking issues while Cursor has the DB open
  const tmpDb = path.join(os.tmpdir(), `cursor-ctx-${Date.now()}.vscdb`);
  try {
    fs.copyFileSync(dbPath, tmpDb);
    const raw = execSync(`sqlite3 "${tmpDb}" "${query}"`, {
      timeout: 5000,
      encoding: 'utf-8',
    }) as string;
    return _parseGenerations([raw]);
  } catch {
    return null;
  } finally {
    try { fs.unlinkSync(tmpDb); } catch { /* ignore */ }
  }
}

function _parseGenerations(values: string[]): string[] | null {
  const prompts: string[] = [];

  for (const raw of values) {
    if (!raw?.trim()) continue;
    try {
      const parsed = JSON.parse(raw) as CursorGeneration[] | unknown;
      if (Array.isArray(parsed)) {
        for (const entry of parsed as CursorGeneration[]) {
          if (entry.textDescription?.trim()) {
            const date = new Date(entry.unixMs).toLocaleString();
            prompts.push(`[${date}] ${entry.textDescription.trim()}`);
          }
        }
      } else {
        const extracted = extractMessagesFromParsed(parsed);
        prompts.push(...extracted);
      }
    } catch {
      // might be partial output from sqlite3 CLI with multiple rows
      const lines = raw.split('\n').filter(l => l.trim().startsWith('['));
      try {
        for (const line of lines) {
          const parsed = JSON.parse(line) as CursorGeneration[];
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (entry.textDescription?.trim()) {
                prompts.push(`[${new Date(entry.unixMs).toLocaleString()}] ${entry.textDescription.trim()}`);
              }
            }
          }
        }
      } catch { /* ignore */ }
    }
  }

  return prompts.length > 0 ? prompts : null;
}

/**
 * Recursively extracts human-readable text from a parsed Cursor chat object.
 */
function extractMessagesFromParsed(obj: unknown, depth = 0): string[] {
  if (depth > 5) return [];
  if (typeof obj === 'string' && obj.length > 20) return [obj];
  if (!obj || typeof obj !== 'object') return [];

  const results: string[] = [];

  if (Array.isArray(obj)) {
    for (const item of obj) {
      results.push(...extractMessagesFromParsed(item, depth + 1));
    }
    return results;
  }

  const record = obj as Record<string, unknown>;

  // Common Cursor chat message fields
  const textFields = ['text', 'content', 'message', 'summary', 'body', 'value'];
  for (const field of textFields) {
    if (typeof record[field] === 'string' && (record[field] as string).length > 20) {
      results.push(record[field] as string);
    }
  }

  for (const val of Object.values(record)) {
    if (typeof val === 'object') {
      results.push(...extractMessagesFromParsed(val, depth + 1));
    }
  }

  return results;
}
