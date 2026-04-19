import * as https from 'https';
import * as vscode from 'vscode';
import { ChatExtract } from '../types';
import { formatDate } from '../utils/fileUtils';

/**
 * Takes raw Cursor chat text and returns a structured ChatExtract.
 *
 * Two modes:
 *   1. LLM mode  — calls OpenAI (or compatible API) for intelligent extraction
 *   2. Local mode — pure regex/heuristic parsing, no API key needed
 *
 * Always falls back to local mode if LLM fails or no key is set.
 */
export async function summarizeChat(rawChat: string): Promise<ChatExtract> {
  const config = vscode.workspace.getConfiguration('aiContext');
  const apiKey = config.get<string>('openaiApiKey', '');
  const model = config.get<string>('summarizeModel', 'gpt-4o-mini');

  if (apiKey) {
    try {
      return await summarizeWithLLM(rawChat, apiKey, model);
    } catch (err) {
      console.error('AI Context: LLM summarize failed, falling back to local', err);
    }
  }

  return summarizeLocally(rawChat);
}

// ─── LLM summarizer ──────────────────────────────────────────────────────────

async function summarizeWithLLM(
  rawChat: string,
  apiKey: string,
  model: string
): Promise<ChatExtract> {
  const prompt = buildExtractionPrompt(rawChat);

  const responseText = await callOpenAI(prompt, apiKey, model);

  // The LLM returns a JSON block — parse it
  const jsonMatch = responseText.match(/```json\s*([\s\S]*?)```/) ??
                    responseText.match(/\{[\s\S]*\}/);

  if (!jsonMatch) {
    throw new Error('LLM did not return parseable JSON');
  }

  const raw = JSON.parse(jsonMatch[1] ?? jsonMatch[0]) as Partial<ChatExtract>;

  return {
    summary: raw.summary ?? '',
    tasksDone: raw.tasksDone ?? [],
    tasksCreated: raw.tasksCreated ?? [],
    decisions: raw.decisions ?? [],
    filesChanged: raw.filesChanged ?? [],
    currentFocus: raw.currentFocus ?? '',
    rawLength: rawChat.length,
    extractedAt: formatDate(),
  };
}

function buildExtractionPrompt(rawChat: string): string {
  const truncated = rawChat.length > 8000 ? rawChat.slice(-8000) : rawChat;

  return `You are extracting structured information from a developer's AI chat session.

Analyze this chat and respond ONLY with a JSON code block in this exact format:

\`\`\`json
{
  "summary": "2-3 sentence description of what was accomplished",
  "tasksDone": ["task 1 that was completed", "task 2"],
  "tasksCreated": ["new task discovered during the session"],
  "decisions": ["decision made: reason why"],
  "filesChanged": ["filename.ts", "other.ts"],
  "currentFocus": "one sentence: what to pick up next time"
}
\`\`\`

Rules:
- summary must be concrete, not vague ("Fixed JWT expiry bug in middleware.ts" not "worked on auth")
- tasksDone: only things fully completed
- tasksCreated: new things that came up that still need work
- decisions: architectural/code decisions like "switched from X to Y because Z"
- filesChanged: only actual code files mentioned
- currentFocus: the most important thing to continue next session

CHAT TRANSCRIPT:
${truncated}`;
}

function callOpenAI(prompt: string, apiKey: string, model: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      max_tokens: 800,
    });

    const req = https.request(
      {
        hostname: 'api.openai.com',
        path: '/v1/chat/completions',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => (data += chunk.toString()));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data) as {
              choices?: Array<{ message?: { content?: string } }>;
              error?: { message: string };
            };
            if (parsed.error) {
              reject(new Error(parsed.error.message));
              return;
            }
            resolve(parsed.choices?.[0]?.message?.content ?? '');
          } catch {
            reject(new Error('Failed to parse OpenAI response'));
          }
        });
      }
    );

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── Local heuristic summarizer (no API key needed) ──────────────────────────

/**
 * Extracts structured info from chat text using pattern matching.
 * Works without any API. Less accurate than LLM but always available.
 */
export function summarizeLocally(rawChat: string): ChatExtract {
  const lines = rawChat.split('\n').map(l => l.trim()).filter(Boolean);

  const filesChanged = extractFiles(rawChat);
  const decisions = extractDecisions(rawChat);
  const tasksDone = extractTasksDone(rawChat);
  const tasksCreated = extractTasksCreated(rawChat);

  // Build a summary from the last substantive assistant message
  const summary = extractSummary(lines);
  const currentFocus = extractCurrentFocus(lines);

  return {
    summary,
    tasksDone,
    tasksCreated,
    decisions,
    filesChanged,
    currentFocus,
    rawLength: rawChat.length,
    extractedAt: formatDate(),
  };
}

function extractFiles(text: string): string[] {
  const patterns = [
    /\b([\w/-]+\.(ts|tsx|js|jsx|py|go|rs|java|css|scss|html|json|md|yaml|yml|env))\b/g,
  ];
  const found = new Set<string>();
  for (const pattern of patterns) {
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      const file = m[1];
      // Filter out things like "node_modules/..." or very short names
      if (file.length > 3 && !file.startsWith('node_modules') && !file.startsWith('.')) {
        found.add(file);
      }
    }
  }
  return [...found].slice(0, 10);
}

function extractDecisions(text: string): string[] {
  const decisionPhrases = [
    /(?:decided|switched|changed|chose|using|will use|going with|instead of)[^\n.]{10,80}/gi,
    /(?:because|reason:|why:)[^\n.]{10,80}/gi,
  ];
  const found: string[] = [];
  for (const p of decisionPhrases) {
    let m: RegExpExecArray | null;
    while ((m = p.exec(text)) !== null) {
      const s = m[0].trim();
      if (s.length > 15) found.push(s);
      if (found.length >= 5) break;
    }
  }
  return found.slice(0, 5);
}

function extractTasksDone(text: string): string[] {
  const patterns = [
    /(?:fixed|completed|done|finished|resolved|implemented)[^\n.]{5,80}/gi,
  ];
  const found: string[] = [];
  for (const p of patterns) {
    let m: RegExpExecArray | null;
    while ((m = p.exec(text)) !== null) {
      found.push(m[0].trim());
      if (found.length >= 5) break;
    }
  }
  return found.slice(0, 5);
}

function extractTasksCreated(text: string): string[] {
  const patterns = [
    /(?:need to|todo:|next:|still need|should|will need)[^\n.]{5,80}/gi,
    /(?:pending|remaining|left to do)[^\n.]{5,80}/gi,
  ];
  const found: string[] = [];
  for (const p of patterns) {
    let m: RegExpExecArray | null;
    while ((m = p.exec(text)) !== null) {
      found.push(m[0].trim());
      if (found.length >= 5) break;
    }
  }
  return found.slice(0, 5);
}

function extractSummary(lines: string[]): string {
  // Take the last 3 substantive lines as a summary
  const substantive = lines
    .filter(l => l.length > 40 && !l.startsWith('```') && !l.startsWith('#'))
    .slice(-5);

  if (substantive.length === 0) {
    return 'Session recorded. No detailed summary available.';
  }

  return substantive.slice(-2).join(' ').slice(0, 300);
}

function extractCurrentFocus(lines: string[]): string {
  const focusPhrases = [
    /(?:next step|next:|continue|pick up|remaining|left)[^\n.]{10,100}/gi,
  ];
  const text = lines.join('\n');
  for (const p of focusPhrases) {
    const m = p.exec(text);
    if (m) return m[0].trim().slice(0, 150);
  }
  return '';
}
