import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { TaskPriority, TaskStatus } from '../types';
import { initContext } from './initContext';

export async function addTask(): Promise<void> {
  const manager = getContextManager();
  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return;
  }

  const mgr = getContextManager()!;

  const title = await vscode.window.showInputBox({
    title: 'AI Context — Add Task',
    prompt: 'Task title',
    placeHolder: 'e.g. Fix PDF export bug',
    ignoreFocusOut: true,
  });

  if (!title?.trim()) return;

  const priorityPick = await vscode.window.showQuickPick(
    [
      { label: '🔴 High', value: 'high' as TaskPriority },
      { label: '🟡 Medium', value: 'medium' as TaskPriority },
      { label: '🟢 Low', value: 'low' as TaskPriority },
    ],
    { title: 'Task priority', ignoreFocusOut: true }
  );

  const statusPick = await vscode.window.showQuickPick(
    [
      { label: '📋 Todo', value: 'todo' as TaskStatus },
      { label: '🔄 In Progress', value: 'in-progress' as TaskStatus },
    ],
    { title: 'Task status', ignoreFocusOut: true }
  );

  const notes = await vscode.window.showInputBox({
    title: 'Notes (optional)',
    prompt: 'Any notes or context for this task?',
    placeHolder: 'e.g. See comment in auth.ts line 42',
    ignoreFocusOut: true,
  });

  const filesInput = await vscode.window.showInputBox({
    title: 'Related files (optional)',
    prompt: 'Comma-separated file paths',
    placeHolder: 'e.g. auth.ts, middleware.ts',
    ignoreFocusOut: true,
  });

  const files = filesInput
    ? filesInput.split(',').map(f => f.trim()).filter(Boolean)
    : [];

  mgr.addTask({
    title: title.trim(),
    status: statusPick?.value ?? 'todo',
    priority: priorityPick?.value ?? 'medium',
    files,
    notes: notes?.trim() ?? '',
  });

  vscode.window.showInformationMessage(`AI Context: Task "${title.trim()}" added.`);
  vscode.commands.executeCommand('aiContextPanel.refresh');
}
