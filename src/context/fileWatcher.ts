import * as vscode from 'vscode';
import { getContextManager } from './contextManager';
import { getRelativePath, getWorkspacePath } from '../utils/pathUtils';
import { writeCursorRule } from '../cursor/cursorRuleWriter';

const IGNORED_PATTERNS = [
  /node_modules/,
  /\.git\//,
  /\.ai-context\//,
  /\.cursor\/rules/,
  /out\//,
  /dist\//,
  /\.DS_Store/,
  /\.vsix$/,
];

function shouldTrack(filePath: string): boolean {
  return !IGNORED_PATTERNS.some(pattern => pattern.test(filePath));
}

// Debounce cursor rule rewrites so we don't hammer the disk on every keystroke
let _debounceTimer: ReturnType<typeof setTimeout> | undefined;
const DEBOUNCE_MS = 3000; // rewrite rule 3 seconds after last save

export function startFileWatcher(disposables: vscode.Disposable[]): void {
  const config = vscode.workspace.getConfiguration('aiContext');
  const autoTrack = config.get<boolean>('autoTrackFiles', true);
  if (!autoTrack) return;

  const onSave = vscode.workspace.onDidSaveTextDocument((doc) => {
    if (!shouldTrack(doc.fileName)) return;

    const manager = getContextManager();
    if (!manager?.isInitialized()) return;

    // 1. Track the file access
    const rel = getRelativePath(doc.fileName);
    manager.trackFileAccess(rel);

    // 2. Debounced: rewrite .cursor/rules/ai-context.mdc with fresh git status
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      try {
        writeCursorRule(manager);
      } catch {
        // silent — never break the save flow
      }
    }, DEBOUNCE_MS);
  });

  disposables.push(onSave);

  // Also rewrite rule when the user switches back to Cursor (window focus)
  const onFocus = vscode.window.onDidChangeWindowState((state) => {
    if (!state.focused) return;
    const manager = getContextManager();
    if (!manager?.isInitialized()) return;
    try {
      writeCursorRule(manager);
    } catch { /* silent */ }
  });

  disposables.push(onFocus);
}
