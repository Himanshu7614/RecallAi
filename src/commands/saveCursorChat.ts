import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { writeCursorRule } from '../cursor/cursorRuleWriter';
import { readCursorChatHistory } from '../cursor/cursorChatReader';
import { getWorkspacePath } from '../utils/pathUtils';
import { initContext } from './initContext';

/**
 * "AI: Save Cursor Chat"
 *
 * Three strategies in order of quality:
 *   1. Auto-read from Cursor's local storage (best, no user action)
 *   2. User pastes chat text from clipboard (good, one extra step)
 *   3. User types a manual summary (fallback)
 *
 * After saving, the context is written to .cursor/rules/ai-context.mdc
 * so the NEXT Cursor chat automatically has full context.
 */
export async function saveCursorChat(): Promise<void> {
  const manager = getContextManager();
  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return;
  }

  const mgr = getContextManager()!;
  const workspace = getWorkspacePath();

  // ── Strategy 1: try reading from Cursor storage ──────────────────────────
  let autoSummary: string | undefined;

  if (workspace) {
    const chatHistory = readCursorChatHistory(workspace);
    if (chatHistory && chatHistory.length > 0) {
      // Take the last few meaningful messages and condense them
      const recent = chatHistory.slice(-6).join('\n\n').slice(0, 1200);
      autoSummary = recent;
    }
  }

  // ── Strategy 2 / 3: ask user ──────────────────────────────────────────────
  const strategyPick = await vscode.window.showQuickPick(
    [
      {
        label: '📋 Paste chat from clipboard',
        description: 'Copy your Cursor chat, then select this',
        value: 'clipboard' as const,
      },
      {
        label: '✏️ Type a manual summary',
        description: 'Describe what you did in this session',
        value: 'manual' as const,
      },
      ...(autoSummary
        ? [
            {
              label: '⚡ Use auto-detected chat history',
              description: 'Found recent Cursor chat data',
              value: 'auto' as const,
            },
          ]
        : []),
    ],
    {
      title: 'AI Context — Save Cursor Chat',
      placeHolder: 'How do you want to save this session?',
      ignoreFocusOut: true,
    }
  );

  if (!strategyPick) return;

  let summary = '';

  switch (strategyPick.value) {
    case 'auto': {
      summary = autoSummary ?? '';
      break;
    }

    case 'clipboard': {
      const clipboardText = await vscode.env.clipboard.readText();
      if (!clipboardText?.trim()) {
        vscode.window.showWarningMessage(
          'AI Context: Clipboard is empty. Copy your Cursor chat first, then run this command again.'
        );
        return;
      }

      // Let user confirm/edit the pasted text
      const confirmed = await vscode.window.showInputBox({
        title: 'AI Context — Confirm Chat Summary',
        prompt: 'Edit the summary to be concise (it will be stored as-is)',
        value: clipboardText.slice(0, 500),
        ignoreFocusOut: true,
      });
      if (!confirmed?.trim()) return;
      summary = confirmed.trim();
      break;
    }

    case 'manual': {
      const typed = await vscode.window.showInputBox({
        title: 'AI Context — Manual Summary',
        prompt: 'What happened in this Cursor chat session?',
        placeHolder: 'e.g. Debugged auth bug, decided to use session over JWT, need to write tests',
        ignoreFocusOut: true,
      });
      if (!typed?.trim()) return;
      summary = typed.trim();
      break;
    }
  }

  if (!summary) return;

  // ── Update tasks (same as saveSession) ───────────────────────────────────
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

    if (selected?.length) {
      for (const pick of selected) {
        const statusPick = await vscode.window.showQuickPick(
          [
            { label: '🔄 In Progress', value: 'in-progress' as const },
            { label: '✅ Done', value: 'done' as const },
            { label: '🚧 Blocked', value: 'blocked' as const },
            { label: '📋 Still Todo', value: 'todo' as const },
          ],
          { title: `Status for: "${pick.label}"`, ignoreFocusOut: true }
        );
        if (statusPick) {
          mgr.updateTask(pick.id, { status: statusPick.value });
          updatedTaskTitles.push(pick.label);
        }
      }
    }
  }

  // ── Persist session ───────────────────────────────────────────────────────
  const recentFiles = mgr.getRecentFiles(5);
  mgr.addSession({
    summary,
    filesChanged: recentFiles,
    tasksUpdated: updatedTaskTitles,
  });

  // ── Write Cursor rule (THE key step) ──────────────────────────────────────
  writeCursorRule(mgr);

  vscode.window.showInformationMessage(
    'AI Context: Session saved → .cursor/rules/ai-context.mdc updated. Your next Cursor chat has full context automatically.'
  );

  vscode.commands.executeCommand('aiContextPanel.refresh');
}
