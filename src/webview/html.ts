import * as vscode from 'vscode';
import { AIContextData, OverallSummary } from '../types';
import { Task } from '../types';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function taskStatusIcon(status: Task['status']): string {
  const icons: Record<Task['status'], string> = {
    'todo': '📋',
    'in-progress': '🔄',
    'done': '✅',
    'blocked': '🚧',
  };
  return icons[status] ?? '📋';
}

function priorityClass(priority: Task['priority']): string {
  const classes: Record<Task['priority'], string> = {
    high: 'priority-high',
    medium: 'priority-medium',
    low: 'priority-low',
  };
  return classes[priority] ?? '';
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString();
  } catch {
    return iso;
  }
}

export function buildWebviewHtml(
  data: AIContextData,
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  overallSummary?: OverallSummary
): string {
  const activeTasks = data.tasks.filter(t => t.status !== 'done');
  const lastSession = data.sessions[0] ?? null;
  const recentFiles = data.recentFiles.slice(0, 6);

  const tasksHtml = activeTasks.length === 0
    ? `<div class="empty-state">No active tasks. <a href="#" onclick="addTask()">Add one →</a></div>`
    : activeTasks.map(t => `
      <div class="task-item ${priorityClass(t.priority)}">
        <div class="task-header">
          <span class="task-icon">${taskStatusIcon(t.status)}</span>
          <span class="task-title">${escapeHtml(t.title)}</span>
          <span class="task-priority">${t.priority}</span>
        </div>
        ${t.files.length > 0 ? `<div class="task-files">${t.files.map(f => `<code>${escapeHtml(f)}</code>`).join(' ')}</div>` : ''}
        ${t.notes ? `<div class="task-notes">${escapeHtml(t.notes)}</div>` : ''}
        <div class="task-actions">
          <button onclick="markDone('${t.id}')" class="btn-small">Mark Done</button>
        </div>
      </div>
    `).join('');

  const totalSessions = overallSummary?.totalSessions ?? 0;
  const historyLines = overallSummary?.projectHistory
    ? overallSummary.projectHistory.split('\n').slice(-4)
    : [];

  const sessionHtml = lastSession
    ? `
      <div class="session-entry">
        <div class="session-date">${formatDateShort(lastSession.date)}</div>
        <div class="session-summary">${escapeHtml(lastSession.summary)}</div>
        ${lastSession.filesChanged.length > 0
          ? `<div class="session-files">${lastSession.filesChanged.map(f => `<code>${escapeHtml(f)}</code>`).join(' ')}</div>`
          : ''}
      </div>
      ${historyLines.length > 1 ? `
        <details style="margin-top:8px">
          <summary style="font-size:10px;color:var(--vscode-descriptionForeground);cursor:pointer">
            View full history (${totalSessions} sessions)
          </summary>
          <div style="margin-top:6px;font-size:11px;line-height:1.6;color:var(--vscode-descriptionForeground)">
            ${historyLines.map(l => `<div>${escapeHtml(l)}</div>`).join('')}
          </div>
        </details>
      ` : ''}
    `
    : `<div class="empty-state">No sessions yet. <a href="#" onclick="summarizeChat()">Summarize a chat →</a></div>`;

  const filesHtml = recentFiles.length === 0
    ? `<div class="empty-state">No files tracked yet.</div>`
    : recentFiles.map(f => `<div class="file-item"><code>${escapeHtml(f)}</code></div>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'unsafe-inline';">
  <title>AI Context</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      padding: 0;
    }

    .header {
      padding: 12px 14px;
      background: var(--vscode-sideBarSectionHeader-background);
      border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border);
    }

    .header-title {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: var(--vscode-sideBarSectionHeader-foreground);
    }

    .project-block {
      padding: 12px 14px;
      background: var(--vscode-editor-background);
      border-bottom: 1px solid var(--vscode-widget-border);
    }

    .project-name {
      font-size: 14px;
      font-weight: 700;
      margin-bottom: 4px;
      color: var(--vscode-foreground);
    }

    .project-meta {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      line-height: 1.5;
    }

    .project-meta span {
      display: block;
    }

    .project-focus {
      margin-top: 6px;
      font-size: 11px;
      padding: 4px 8px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      border-radius: 4px;
      display: inline-block;
    }

    .actions-row {
      display: flex;
      gap: 6px;
      padding: 10px 14px;
      background: var(--vscode-sideBar-background);
      border-bottom: 1px solid var(--vscode-widget-border);
      flex-wrap: wrap;
    }

    .btn {
      flex: 1;
      min-width: 80px;
      padding: 6px 10px;
      font-size: 11px;
      font-weight: 600;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      text-align: center;
      white-space: nowrap;
      transition: opacity 0.15s;
    }

    .btn:hover { opacity: 0.85; }

    .btn-primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }

    .btn-secondary {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
    }

    .btn-resume {
      background: #1e8f4e;
      color: #fff;
      font-size: 12px;
      padding: 8px 12px;
    }

    .btn-cursor {
      background: #6c3fc5;
      color: #fff;
      font-size: 11px;
      padding: 6px 12px;
    }

    .section {
      padding: 10px 14px;
      border-bottom: 1px solid var(--vscode-widget-border);
    }

    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }

    .section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: var(--vscode-sideBarSectionHeader-foreground);
    }

    .section-action {
      font-size: 11px;
      color: var(--vscode-textLink-foreground);
      cursor: pointer;
      background: none;
      border: none;
      padding: 0;
    }

    .section-action:hover { text-decoration: underline; }

    .task-item {
      padding: 8px 10px;
      margin-bottom: 6px;
      background: var(--vscode-editor-background);
      border-radius: 4px;
      border-left: 3px solid var(--vscode-widget-border);
    }

    .task-item.priority-high  { border-left-color: #e85555; }
    .task-item.priority-medium { border-left-color: #e8b455; }
    .task-item.priority-low   { border-left-color: #55a4e8; }

    .task-header {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .task-icon { font-size: 12px; }

    .task-title {
      flex: 1;
      font-size: 12px;
      font-weight: 600;
      word-break: break-word;
    }

    .task-priority {
      font-size: 10px;
      text-transform: uppercase;
      color: var(--vscode-descriptionForeground);
    }

    .task-files {
      margin-top: 4px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .task-notes {
      margin-top: 4px;
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      font-style: italic;
    }

    .task-actions {
      margin-top: 6px;
    }

    .btn-small {
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 3px;
      border: 1px solid var(--vscode-button-border);
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      cursor: pointer;
    }

    .btn-small:hover { opacity: 0.8; }

    code {
      font-family: var(--vscode-editor-font-family);
      font-size: 10px;
      padding: 1px 4px;
      background: var(--vscode-textCodeBlock-background);
      border-radius: 3px;
      color: var(--vscode-textPreformat-foreground);
    }

    .session-entry {
      padding: 8px 10px;
      background: var(--vscode-editor-background);
      border-radius: 4px;
    }

    .session-date {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      margin-bottom: 4px;
    }

    .session-summary {
      font-size: 12px;
      line-height: 1.4;
    }

    .session-files {
      margin-top: 6px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .file-item {
      padding: 2px 0;
    }

    .empty-state {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      font-style: italic;
    }

    .empty-state a {
      color: var(--vscode-textLink-foreground);
      cursor: pointer;
      text-decoration: none;
    }

    .empty-state a:hover { text-decoration: underline; }

    .resume-section {
      padding: 12px 14px;
      text-align: center;
      background: var(--vscode-editor-background);
    }
  </style>
</head>
<body>

  <div class="header">
    <div class="header-title">⚡ AI Context — Project Memory</div>
    <div style="font-size:10px;color:#4ec9b0;padding:2px 14px 6px;display:flex;align-items:center;gap:4px">
      <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#4ec9b0"></span>
      Auto-updating after every chat
    </div>
  </div>

  <div class="project-block">
    <div class="project-name">${escapeHtml(data.project.name || 'My Project')}</div>
    <div class="project-meta">
      ${data.project.stack ? `<span>Stack: ${escapeHtml(data.project.stack)}</span>` : ''}
      ${data.project.goal ? `<span>Goal: ${escapeHtml(data.project.goal)}</span>` : ''}
    </div>
    ${data.project.currentFocus ? `<div class="project-focus">🎯 ${escapeHtml(data.project.currentFocus)}</div>` : ''}
  </div>

  <div class="actions-row">
    <button class="btn btn-secondary" onclick="editProject()">✏️ Edit Info</button>
    <button class="btn btn-secondary" onclick="saveSession()">💾 Save Session</button>
    <button class="btn btn-secondary" onclick="loadContext()">📋 Copy Context</button>
  </div>

  <div class="resume-section">
    <button class="btn btn-resume" style="width:100%;margin-bottom:6px" onclick="resumeAI()">🚀 Resume AI Chat</button>
    <button class="btn btn-cursor" style="width:100%;margin-bottom:6px" onclick="summarizeChat()">🧠 Summarize This Chat</button>
    <button class="btn btn-secondary" style="width:100%;font-size:10px" onclick="saveCursorChat()">💾 Quick Save Session</button>
  </div>

  <div class="section">
    <div class="section-header">
      <span class="section-title">Active Tasks (${activeTasks.length})</span>
      <button class="section-action" onclick="addTask()">+ Add</button>
    </div>
    ${tasksHtml}
  </div>

  <div class="section">
    <div class="section-header">
      <span class="section-title">Sessions${totalSessions > 0 ? ` (${totalSessions} total)` : ''}</span>
      <button class="section-action" onclick="summarizeChat()">+ Summarize</button>
    </div>
    ${sessionHtml}
  </div>

  <div class="section">
    <div class="section-header">
      <span class="section-title">Recent Files</span>
    </div>
    ${filesHtml}
  </div>

  <script>
    const vscode = acquireVsCodeApi();

    function editProject()    { vscode.postMessage({ command: 'editProject' }); }
    function saveSession()    { vscode.postMessage({ command: 'saveSession' }); }
    function loadContext()    { vscode.postMessage({ command: 'loadContext' }); }
    function resumeAI()       { vscode.postMessage({ command: 'resumeAI' }); }
    function addTask()        { vscode.postMessage({ command: 'addTask' }); }
    function markDone(id)     { vscode.postMessage({ command: 'markDone', id }); }
    function saveCursorChat() { vscode.postMessage({ command: 'saveCursorChat' }); }
    function summarizeChat()  { vscode.postMessage({ command: 'summarizeChat' }); }
  </script>
</body>
</html>`;
}
