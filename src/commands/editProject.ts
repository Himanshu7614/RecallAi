import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { initContext } from './initContext';

export async function editProject(): Promise<void> {
  const manager = getContextManager();
  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return;
  }

  const mgr = getContextManager()!;
  const current = mgr.getProject();

  const name = await vscode.window.showInputBox({
    title: 'AI Context — Project Setup (1/4)',
    prompt: 'Project name',
    value: current.name,
    ignoreFocusOut: true,
  });
  if (name === undefined) return;

  const stack = await vscode.window.showInputBox({
    title: 'AI Context — Project Setup (2/4)',
    prompt: 'Tech stack (e.g. Next.js, TypeScript, PostgreSQL)',
    value: current.stack,
    placeHolder: 'e.g. React, Node.js, MongoDB',
    ignoreFocusOut: true,
  });
  if (stack === undefined) return;

  const goal = await vscode.window.showInputBox({
    title: 'AI Context — Project Setup (3/4)',
    prompt: 'Project goal (one sentence)',
    value: current.goal,
    placeHolder: 'e.g. A SaaS tool that helps developers track AI context',
    ignoreFocusOut: true,
  });
  if (goal === undefined) return;

  const currentFocus = await vscode.window.showInputBox({
    title: 'AI Context — Project Setup (4/4)',
    prompt: 'Current focus (what are you working on RIGHT NOW?)',
    value: current.currentFocus,
    placeHolder: 'e.g. Building the sidebar UI',
    ignoreFocusOut: true,
  });
  if (currentFocus === undefined) return;

  mgr.saveProject({
    name: name.trim() || current.name,
    stack: stack.trim(),
    goal: goal.trim(),
    currentFocus: currentFocus.trim(),
  });

  vscode.window.showInformationMessage('AI Context: Project info saved.');
  vscode.commands.executeCommand('aiContextPanel.refresh');
}
