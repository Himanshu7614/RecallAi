import * as vscode from 'vscode';
import { initContext } from './commands/initContext';
import { saveSession } from './commands/saveSession';
import { loadContext } from './commands/loadContext';
import { resumeAI } from './commands/resumeAI';
import { addTask } from './commands/addTask';
import { editProject } from './commands/editProject';
import { saveCursorChat } from './commands/saveCursorChat';
import { summarizeCursorChat } from './commands/summarizeChat';
import { startFileWatcher } from './context/fileWatcher';
import { getContextManager, resetContextManager } from './context/contextManager';
import { writeCursorRule } from './cursor/cursorRuleWriter';
import { startAutoContextUpdater } from './cursor/autoContextUpdater';
import { AIContextPanel } from './webview/panel';

export function activate(context: vscode.ExtensionContext): void {
  // ─── Sidebar panel provider ──────────────────────────────────────────────
  const panelProvider = new AIContextPanel(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(AIContextPanel.viewType, panelProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  // Allow panel refresh from other commands
  context.subscriptions.push(
    vscode.commands.registerCommand('aiContextPanel.refresh', () => {
      panelProvider.refresh();
    })
  );

  // ─── Commands ─────────────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.init', () => initContext(false))
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.saveSession', saveSession)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.loadContext', loadContext)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.resumeAI', resumeAI)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.showPanel', () => {
      vscode.commands.executeCommand('aiContextPanel.focus');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.addTask', addTask)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.editProject', editProject)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.saveCursorChat', saveCursorChat)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aiContext.summarizeChat', summarizeCursorChat)
  );

  // ─── File watcher ─────────────────────────────────────────────────────────
  startFileWatcher(context.subscriptions);

  // ─── Auto-init on workspace open ─────────────────────────────────────────
  const config = vscode.workspace.getConfiguration('aiContext');
  const autoInit = config.get<boolean>('autoInit', true);

  if (autoInit && vscode.workspace.workspaceFolders?.length) {
    // Small delay so VS Code UI settles before showing notifications
    setTimeout(async () => {
      await initContext(true);
      const mgr = getContextManager();
      if (mgr?.isInitialized()) writeCursorRule(mgr);
      panelProvider.refresh();

      // ─── Auto context updater — watches Cursor DB after init ─────────────
      startAutoContextUpdater(context.subscriptions);
    }, 2000);
  }

  // Re-init if the user opens a new workspace folder
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      resetContextManager();
      if (autoInit) {
        initContext(true).then(() => panelProvider.refresh());
      }
    })
  );
}

export function deactivate(): void {
  resetContextManager();
}
