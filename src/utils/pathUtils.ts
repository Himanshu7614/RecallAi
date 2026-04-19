import * as path from 'path';
import * as vscode from 'vscode';

export const AI_CONTEXT_DIR = '.ai-context';

export function getWorkspacePath(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

export function getContextDir(): string | undefined {
  const workspace = getWorkspacePath();
  if (!workspace) return undefined;
  return path.join(workspace, AI_CONTEXT_DIR);
}

export function getContextFilePath(filename: string): string | undefined {
  const dir = getContextDir();
  if (!dir) return undefined;
  return path.join(dir, filename);
}

export function getRelativePath(absolutePath: string): string {
  const workspace = getWorkspacePath();
  if (!workspace) return absolutePath;
  return path.relative(workspace, absolutePath);
}

export const FILES = {
  PROJECT: 'project.json',
  TASKS: 'tasks.json',
  SESSION_LOG: 'session-log.json',
  CODE_MAP: 'code-map.json',
  DECISIONS: 'decisions.json',
  META: 'meta.json',
  OVERALL_SUMMARY: 'overall-summary.json',
} as const;
