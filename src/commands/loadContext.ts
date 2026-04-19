import * as vscode from 'vscode';
import { getContextManager } from '../context/contextManager';
import { ContextBuilder } from '../context/contextBuilder';
import { initContext } from './initContext';

export async function loadContext(): Promise<string | undefined> {
  const manager = getContextManager();

  if (!manager?.isInitialized()) {
    const ok = await initContext(true);
    if (!ok) return undefined;
  }

  const mgr = getContextManager()!;
  const builder = new ContextBuilder(mgr);
  const prompt = builder.buildPrompt();

  await vscode.env.clipboard.writeText(prompt);

  const action = await vscode.window.showInformationMessage(
    'AI Context: Context copied to clipboard! Paste it at the start of your AI chat.',
    'Open Preview',
    'OK'
  );

  if (action === 'Open Preview') {
    const doc = await vscode.workspace.openTextDocument({
      content: prompt,
      language: 'markdown',
    });
    vscode.window.showTextDocument(doc, { preview: true });
  }

  return prompt;
}
