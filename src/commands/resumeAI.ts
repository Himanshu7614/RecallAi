import * as vscode from 'vscode';
import { loadContext } from './loadContext';

const CHAT_URLS: Record<string, string> = {
  chatgpt: 'https://chat.openai.com',
  claude: 'https://claude.ai',
  cursor: 'cursor://anysphere.cursor-nightly/new-chat',
  custom: '',
};

export async function resumeAI(): Promise<void> {
  const prompt = await loadContext();
  if (!prompt) return;

  const config = vscode.workspace.getConfiguration('aiContext');
  const target = config.get<string>('chatTarget', 'chatgpt');
  const customUrl = config.get<string>('customChatUrl', '');

  let url = target === 'custom' ? customUrl : CHAT_URLS[target] ?? CHAT_URLS.chatgpt;

  if (!url) {
    const input = await vscode.window.showInputBox({
      title: 'Open AI Chat',
      prompt: 'Enter the URL of your AI chat (e.g. https://chat.openai.com)',
      placeHolder: 'https://chat.openai.com',
    });
    if (!input) return;
    url = input;
  }

  try {
    await vscode.env.openExternal(vscode.Uri.parse(url));
    vscode.window.showInformationMessage(
      'AI Context: Context is in your clipboard — paste it to resume your session!'
    );
  } catch {
    vscode.window.showErrorMessage(`AI Context: Could not open "${url}"`);
  }
}
