import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { findWorkspaceStorageDir } from './cursorChatReader';
import { getContextManager } from '../context/contextManager';
import { writeCursorRule } from './cursorRuleWriter';
import { summarizeLocally } from '../context/summarizer';
import { getWorkspacePath } from '../utils/pathUtils';
import { formatDate } from '../utils/fileUtils';

interface CursorGeneration {
  unixMs: number;
  generationUUID: string;
  type: string;
  textDescription?: string;
}

/**
 * AutoContextUpdater
 *
 * Watches Cursor's SQLite WAL file for any write activity.
 * When new AI chat entries appear, automatically:
 *   1. Extracts new prompts/responses
 *   2. Updates session log
 *   3. Rewrites .cursor/rules/ai-context.mdc
 *
 * This means ZERO manual commands needed — context stays fresh
 * after every single chat message automatically.
 */
export class AutoContextUpdater {
  private _watcher: fs.FSWatcher | undefined;
  private _debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private _lastKnownGenerationIds = new Set<string>();
  private _storageDir: string | undefined;
  private _dbPath: string | undefined;
  private _statusBar: vscode.StatusBarItem;
  private _isRunning = false;

  private static readonly DEBOUNCE_MS = 8000; // wait 8s after last DB write before processing

  constructor() {
    this._statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this._statusBar.text = '$(sync) AI Context';
    this._statusBar.tooltip = 'AI Context: auto-updating';
    this._statusBar.command = 'aiContext.showPanel';
  }

  start(disposables: vscode.Disposable[]): void {
    const config = vscode.workspace.getConfiguration('aiContext');
    const autoUpdate = config.get<boolean>('autoUpdate', true);
    if (!autoUpdate) return;

    const workspace = getWorkspacePath();
    if (!workspace) return;

    this._storageDir = findWorkspaceStorageDir(workspace);
    if (!this._storageDir) {
      // Retry after a delay — Cursor may not have created storage yet
      setTimeout(() => this.start(disposables), 10000);
      return;
    }

    this._dbPath = path.join(this._storageDir, 'state.vscdb');
    const walPath = path.join(this._storageDir, 'state.vscdb-wal');

    // Load existing generation IDs so we only process NEW ones
    this._loadExistingGenerationIds();

    // Watch the WAL file — Cursor writes here on every DB transaction
    const watchTarget = fs.existsSync(walPath) ? walPath : this._storageDir;

    try {
      this._watcher = fs.watch(watchTarget, () => {
        this._onDbActivity();
      });
      this._isRunning = true;
      this._statusBar.show();
    } catch {
      // File watching not available — fall back to polling every 2 minutes
      const interval = setInterval(() => this._onDbActivity(), 120000);
      disposables.push({ dispose: () => clearInterval(interval) });
      this._isRunning = true;
      this._statusBar.show();
    }

    disposables.push(this);
  }

  dispose(): void {
    this._watcher?.close();
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._statusBar.dispose();
    this._isRunning = false;
  }

  get isRunning(): boolean { return this._isRunning; }

  // ─── Private ──────────────────────────────────────────────────────────────

  private _onDbActivity(): void {
    // Debounce: wait until chat activity settles before processing
    if (this._debounceTimer) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this._processNewGenerations();
    }, AutoContextUpdater.DEBOUNCE_MS);
  }

  private _loadExistingGenerationIds(): void {
    const generations = this._readGenerations();
    for (const g of generations) {
      this._lastKnownGenerationIds.add(g.generationUUID);
    }
  }

  private _processNewGenerations(): void {
    const manager = getContextManager();
    if (!manager?.isInitialized()) return;

    const generations = this._readGenerations();
    const newGenerations = generations.filter(
      g => !this._lastKnownGenerationIds.has(g.generationUUID)
    );

    if (newGenerations.length === 0) return;

    // Mark all as seen
    for (const g of newGenerations) {
      this._lastKnownGenerationIds.add(g.generationUUID);
    }

    // Only process composer/chat entries with actual text
    const meaningful = newGenerations.filter(
      g => (g.type === 'composer' || g.type === 'chat') && g.textDescription?.trim()
    );

    if (meaningful.length === 0) {
      // Still rewrite rule to pick up git changes
      writeCursorRule(manager);
      return;
    }

    // Build a mini-summary from the new prompts
    const promptTexts = meaningful
      .map(g => g.textDescription!.trim())
      .join('\n\n');

    const extract = summarizeLocally(promptTexts);

    // Merge into rolling history
    manager.mergeExtract({
      ...extract,
      summary: extract.summary || this._buildAutoSummary(meaningful),
      rawLength: promptTexts.length,
      extractedAt: formatDate(),
    });

    // Update recent files from extract
    extract.filesChanged.forEach(f => manager.trackFileAccess(f));

    // Auto-create new tasks discovered in chat
    if (extract.tasksCreated.length > 0) {
      for (const title of extract.tasksCreated) {
        const existing = manager.getTasks().find(
          t => t.title.toLowerCase() === title.toLowerCase()
        );
        if (!existing) {
          manager.addTask({
            title,
            status: 'todo',
            priority: 'medium',
            files: [],
            notes: 'Auto-extracted from Cursor chat',
          });
        }
      }
    }

    // Save as session entry
    manager.addSession({
      summary: extract.summary || this._buildAutoSummary(meaningful),
      filesChanged: extract.filesChanged,
      tasksUpdated: [],
    });

    // Rewrite the cursor rule with fresh data
    writeCursorRule(manager);

    // Update status bar to confirm
    this._flashStatusBar(`$(check) AI Context updated (${meaningful.length} new)`);

    // Refresh sidebar
    vscode.commands.executeCommand('aiContextPanel.refresh');
  }

  private _readGenerations(): CursorGeneration[] {
    if (!this._dbPath || !fs.existsSync(this._dbPath)) return [];

    try {
      const { execSync } = require('child_process') as typeof import('child_process');
      const tmpDb = path.join(require('os').tmpdir(), `cursor-ac-${Date.now()}.vscdb`);

      try {
        fs.copyFileSync(this._dbPath, tmpDb);
        const raw = execSync(
          `sqlite3 "${tmpDb}" "SELECT value FROM ItemTable WHERE key='aiService.generations';"`,
          { timeout: 5000, encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
        ) as string;

        const parsed = JSON.parse(raw.trim()) as CursorGeneration[];
        return Array.isArray(parsed) ? parsed : [];
      } finally {
        try { fs.unlinkSync(tmpDb); } catch { /* ignore */ }
      }
    } catch {
      return [];
    }
  }

  private _buildAutoSummary(generations: CursorGeneration[]): string {
    const prompts = generations
      .map(g => g.textDescription?.trim())
      .filter(Boolean)
      .slice(-3);

    if (prompts.length === 0) return 'Auto-captured Cursor chat session';

    const last = prompts[prompts.length - 1]!;
    return `Chat session: ${last.slice(0, 120)}${last.length > 120 ? '...' : ''}`;
  }

  private _flashStatusBar(message: string): void {
    this._statusBar.text = message;
    setTimeout(() => {
      this._statusBar.text = '$(sync) AI Context';
    }, 4000);
  }
}

// Singleton
let _instance: AutoContextUpdater | undefined;

export function startAutoContextUpdater(disposables: vscode.Disposable[]): AutoContextUpdater {
  _instance = new AutoContextUpdater();
  _instance.start(disposables);
  return _instance;
}
