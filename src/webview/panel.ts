import * as vscode from 'vscode';
import { buildWebviewHtml } from './html';
import { getContextManager } from '../context/contextManager';

export class AIContextPanel implements vscode.WebviewViewProvider {
  public static readonly viewType = 'aiContextPanel';
  private _view?: vscode.WebviewView;

  constructor(private readonly _extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._extensionUri],
    };

    this._render();

    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message.command) {
        case 'editProject':
          await vscode.commands.executeCommand('aiContext.editProject');
          break;
        case 'saveSession':
          await vscode.commands.executeCommand('aiContext.saveSession');
          break;
        case 'loadContext':
          await vscode.commands.executeCommand('aiContext.loadContext');
          break;
        case 'resumeAI':
          await vscode.commands.executeCommand('aiContext.resumeAI');
          break;
        case 'addTask':
          await vscode.commands.executeCommand('aiContext.addTask');
          break;
        case 'markDone':
          await this._markTaskDone(message.id);
          break;
        case 'saveCursorChat':
          await vscode.commands.executeCommand('aiContext.saveCursorChat');
          break;
        case 'summarizeChat':
          await vscode.commands.executeCommand('aiContext.summarizeChat');
          break;
      }
    });
  }

  refresh(): void {
    this._render();
  }

  private async _markTaskDone(id: string): Promise<void> {
    const manager = getContextManager();
    if (!manager) return;
    manager.updateTask(id, { status: 'done' });
    this._render();
  }

  private _render(): void {
    if (!this._view) return;

    const manager = getContextManager();

    if (!manager?.isInitialized()) {
      this._view.webview.html = this._getLoadingHtml();
      return;
    }

    const data = manager.getAll();
    const overallSummary = manager.getOverallSummary();
    this._view.webview.html = buildWebviewHtml(data, this._view.webview, this._extensionUri, overallSummary);
  }

  private _getLoadingHtml(): string {
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      padding: 20px 14px;
      text-align: center;
    }
    .icon { font-size: 32px; margin-bottom: 12px; }
    h2 { font-size: 13px; margin-bottom: 8px; }
    p { font-size: 11px; color: var(--vscode-descriptionForeground); line-height: 1.5; }
    button {
      margin-top: 16px;
      padding: 8px 16px;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
    }
    button:hover { opacity: 0.85; }
  </style>
</head>
<body>
  <div class="icon">⚡</div>
  <h2>AI Context</h2>
  <p>Persistent project memory for your AI chats.<br>Initialize to get started.</p>
  <button onclick="init()">Initialize Context</button>
  <script>
    const vscode = acquireVsCodeApi();
    function init() { vscode.postMessage({ command: 'init' }); }
  </script>
</body>
</html>`;
  }
}
