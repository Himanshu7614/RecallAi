import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { summarizeChat } from '../context/summarizer';
import { writeCursorRule } from '../cursor/cursorRuleWriter';
import { readCursorChatHistory } from '../cursor/cursorChatReader';
import { getWorkspacePath } from '../utils/pathUtils';
import { initContext } from './initContext';
import { ChatExtract } from '../types';

/**
 * "AI: Summarize This Chat"
 *
 * Three ways to get the raw chat:
 *   1. Auto-read from Cursor's local storage (best, no user action)
 *   2. User pastes clipboard (Cmd+A in chat → Cmd+C → run this)
 *   3. User types a manual summary (fallback, always works)
 *
 * After extraction, merges into the rolling overall-summary.json and
 * rewrites .cursor/rules/ai-context.mdc so the NEXT chat is fully loaded.
 */
export async function summarizeCursorChat(): Promise<void> {
  const manager = getContextManager();
  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return;
  }

  const mgr = getContextManager()!;
  const workspace = getWorkspacePath();
  const config = vscode.workspace.getConfiguration('aiContext');
  const hasApiKey = !!config.get<string>('openaiApiKey', '');

  // ── Try auto-reading Cursor storage ──────────────────────────────────────
  let autoDetected: string | undefined;
  if (workspace) {
    const history = readCursorChatHistory(workspace);
    if (history && history.length > 0) {
      autoDetected = history.join('\n\n');
    }
  }

  // ── Ask user how to get the chat ─────────────────────────────────────────
  const options = [
    {
      label: '$(clippy) Paste chat from clipboard',
      description: 'Select all text in Cursor chat (Cmd+A), copy, then pick this',
      value: 'clipboard' as const,
    },
    {
      label: '$(edit) Type a manual summary',
      description: 'Write a one-sentence summary yourself',
      value: 'manual' as const,
    },
    ...(autoDetected
      ? [{ label: '$(zap) Auto-detected chat history', description: 'Found data in Cursor storage', value: 'auto' as const }]
      : []),
  ];

  const pick = await vscode.window.showQuickPick(options, {
    title: 'AI: Summarize This Chat',
    placeHolder: hasApiKey
      ? 'How do you want to capture this chat? (OpenAI key found — will use AI summary)'
      : 'How do you want to capture this chat? (No API key — using local extraction)',
    ignoreFocusOut: true,
  });

  if (!pick) return;

  let rawText = '';

  switch (pick.value) {
    case 'auto':
      rawText = autoDetected ?? '';
      break;

    case 'clipboard': {
      rawText = await vscode.env.clipboard.readText();
      if (!rawText?.trim()) {
        vscode.window.showWarningMessage(
          'AI Context: Clipboard is empty. In Cursor chat: Cmd+A to select all, Cmd+C to copy, then run this command again.'
        );
        return;
      }
      break;
    }

    case 'manual': {
      const typed = await vscode.window.showInputBox({
        title: 'AI: Summarize This Chat — Manual',
        prompt: 'What happened in this chat session? Be specific.',
        placeHolder: 'e.g. Fixed JWT expiry bug in middleware.ts, switched to session auth, still need tests',
        ignoreFocusOut: true,
      });
      if (!typed?.trim()) return;

      // Build a minimal extract from manual input
      const manualExtract: ChatExtract = {
        summary: typed.trim(),
        tasksDone: [],
        tasksCreated: [],
        decisions: [],
        filesChanged: mgr.getRecentFiles(5),
        currentFocus: '',
        rawLength: typed.length,
        extractedAt: new Date().toISOString(),
      };

      await _finalize(mgr, manualExtract);
      return;
    }
  }

  if (!rawText.trim()) {
    vscode.window.showWarningMessage('AI Context: No chat content found.');
    return;
  }

  // ── Summarize ─────────────────────────────────────────────────────────────
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: hasApiKey
        ? 'AI Context: Summarizing chat with AI...'
        : 'AI Context: Extracting chat info locally...',
      cancellable: false,
    },
    async () => {
      const extract = await summarizeChat(rawText);
      await _finalize(mgr, extract);
    }
  );
}

async function _finalize(
  mgr: ReturnType<typeof getContextManager> & object,
  extract: ChatExtract
): Promise<void> {
  // Merge into rolling history
  mgr.mergeExtract(extract);

  // Save as a regular session entry too
  mgr.addSession({
    summary: extract.summary,
    filesChanged: extract.filesChanged,
    tasksUpdated: extract.tasksDone,
  });

  // Auto-create tasks for anything discovered
  if (extract.tasksCreated.length > 0) {
    const createNew = await vscode.window.showQuickPick(
      [
        { label: 'Yes — add them to task list', value: true },
        { label: 'No — skip', value: false },
      ],
      {
        title: `Found ${extract.tasksCreated.length} new task(s) in this chat — add them?`,
        ignoreFocusOut: true,
      }
    );

    if (createNew?.value) {
      for (const title of extract.tasksCreated) {
        mgr.addTask({
          title,
          status: 'todo',
          priority: 'medium',
          files: [],
          notes: 'Auto-extracted from chat',
        });
      }
    }
  }

  // Update current focus if the chat gave us one
  if (extract.currentFocus) {
    mgr.saveProject({ currentFocus: extract.currentFocus });
  }

  // Rewrite the Cursor rule with fresh data
  writeCursorRule(mgr);

  // Show what was extracted
  const lines = [
    `Summary: ${extract.summary}`,
    extract.tasksDone.length > 0 ? `Completed: ${extract.tasksDone.join(', ')}` : '',
    extract.tasksCreated.length > 0 ? `New tasks: ${extract.tasksCreated.join(', ')}` : '',
    extract.decisions.length > 0 ? `Decisions: ${extract.decisions.length} captured` : '',
    extract.currentFocus ? `Next focus: ${extract.currentFocus}` : '',
    '',
    '.cursor/rules/ai-context.mdc updated — next Cursor chat is auto-loaded.',
  ].filter(Boolean).join('\n');

  const action = await vscode.window.showInformationMessage(
    `AI Context: Chat summarized. History updated.`,
    'View Extract'
  );

  if (action === 'View Extract') {
    const doc = await vscode.workspace.openTextDocument({
      content: lines,
      language: 'markdown',
    });
    vscode.window.showTextDocument(doc, { preview: true });
  }

  vscode.commands.executeCommand('aiContextPanel.refresh');
}
