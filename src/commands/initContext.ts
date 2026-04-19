import * as vscode from 'vscode';
import { getContextManager, resetContextManager } from '../context/contextManager';
import { getWorkspacePath } from '../utils/pathUtils';

export async function initContext(silent = false): Promise<boolean> {
  const workspace = getWorkspacePath();

  if (!workspace) {
    if (!silent) {
      vscode.window.showErrorMessage(
        'AI Context: No workspace folder open. Please open a project folder first.'
      );
    }
    return false;
  }

  resetContextManager();
  const manager = getContextManager();

  if (!manager) {
    vscode.window.showErrorMessage('AI Context: Could not initialize context manager.');
    return false;
  }

  const alreadyExists = manager.isInitialized();
  manager.initialize();

  if (!silent) {
    if (alreadyExists) {
      vscode.window.showInformationMessage(
        'AI Context: Context already exists. Files verified.'
      );
    } else {
      const action = await vscode.window.showInformationMessage(
        'AI Context: Initialized! Set up your project info to get started.',
        'Set Up Now',
        'Later'
      );
      if (action === 'Set Up Now') {
        vscode.commands.executeCommand('aiContext.editProject');
      }
    }
  }

  return true;
}
