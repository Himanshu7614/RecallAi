import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { writeCursorRule } from '../cursor/cursorRuleWriter';
import { initContext } from './initContext';

export async function saveSession(): Promise<void> {
  const manager = getContextManager();

  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return;
  }

  const mgr = getContextManager()!;

  const summary = await vscode.window.showInputBox({
    title: 'AI Context — Save Session',
    prompt: 'Summarize what you did in this session',
    placeHolder:
      'e.g. Fixed auth bug, updated middleware.ts, pending tests for login flow',
    ignoreFocusOut: true,
  });

  if (!summary?.trim()) return;

  const recentFiles = mgr.getRecentFiles(5);
  const activeTasks = mgr.getActiveTasks();

  const updatedTaskTitles: string[] = [];

  if (activeTasks.length > 0) {
    const picks = activeTasks.map(t => ({
      label: t.title,
      description: `[${t.status}] ${t.priority}`,
      id: t.id,
      picked: false,
    }));

    const selected = await vscode.window.showQuickPick(picks, {
      title: 'Which tasks did you work on? (optional)',
      canPickMany: true,
      ignoreFocusOut: true,
    });

    if (selected && selected.length > 0) {
      for (const pick of selected) {
        const statusPick = await vscode.window.showQuickPick(
          [
            { label: '🔄 In Progress', value: 'in-progress' as const },
            { label: '✅ Done', value: 'done' as const },
            { label: '🚧 Blocked', value: 'blocked' as const },
            { label: '📋 Still Todo', value: 'todo' as const },
          ],
          {
            title: `Update status for: "${pick.label}"`,
            ignoreFocusOut: true,
          }
        );

        if (statusPick) {
          mgr.updateTask(pick.id, { status: statusPick.value });
          updatedTaskTitles.push(pick.label);
        }
      }
    }
  }

  mgr.addSession({
    summary: summary.trim(),
    filesChanged: recentFiles,
    tasksUpdated: updatedTaskTitles,
  });

  // Keep .cursor/rules/ai-context.mdc in sync so next Cursor chat is auto-loaded
  writeCursorRule(mgr);

  vscode.window.showInformationMessage(
    `AI Context: Session saved. ${updatedTaskTitles.length > 0 ? `Updated ${updatedTaskTitles.length} task(s).` : ''} Cursor rule updated.`
  );

  vscode.commands.executeCommand('aiContextPanel.refresh');
}
