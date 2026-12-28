import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface TestWrongWord {
  word: string;
  userAnswer: string;
  correctAnswer: string;
}

export interface TestItem {
  word: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean | null;
}

export interface TestRecord {
  id: string;
  createdAt: number;
  mode: 'zh2en' | 'en2zh';
  dateStart: string;
  dateEnd: string;
  plannedCount: number;
  completedCount: number;
  correctCount: number;
  accuracy: number;
  status: 'completed' | 'unfinished';
  wrongWords: TestWrongWord[];
  items: TestItem[];
  selfChecks?: Record<string, boolean>;
}

export interface PausedTest {
  mode: 'zh2en' | 'en2zh';
  dateStart: string;
  dateEnd: string;
  plannedCount: number;
  words: string[];
  currentIndex: number;
  answers: { word: string; userAnswer: string }[];
  input?: string;
  startedAt: number;
}

let recordCache: TestRecord[] | null = null;
let pausedCache: PausedTest | null | undefined;

export function resetTestsCache(): void {
  recordCache = null;
  pausedCache = undefined;
}

function recordsFile(): string {
  return path.join(app.getPath('userData'), 'test-records.json');
}

function pausedFile(): string {
  return path.join(app.getPath('userData'), 'paused-test.json');
}

async function readRecords(): Promise<TestRecord[]> {
  if (recordCache) {
    return recordCache;
  }
  try {
    const raw = await readFile(recordsFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    recordCache = Array.isArray(parsed) ? (parsed as TestRecord[]) : [];
  } catch {
    recordCache = [];
  }
  return recordCache;
}

async function writeRecords(records: TestRecord[]): Promise<void> {
  recordCache = records;
  await writeFile(recordsFile(), JSON.stringify(records, null, 2), 'utf-8');
}

export async function listTests(): Promise<TestRecord[]> {
  const records = await readRecords();
  return [...records].sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveTest(
  record: Omit<TestRecord, 'id' | 'createdAt'>,
): Promise<TestRecord[]> {
  const records = await readRecords();
  records.unshift({
    ...record,
    id: randomUUID(),
    createdAt: Date.now(),
  });
  await writeRecords(records);
  return listTests();
}

export async function updateTestSelfChecks(
  id: string,
  checks: Record<string, boolean>,
): Promise<TestRecord[]> {
  const records = await readRecords();
  const record = records.find((item) => item.id === id);
  if (!record || record.mode !== 'en2zh') {
    return listTests();
  }
  const normalized: Record<string, boolean> = {};
  let checked = 0;
  let correct = 0;
  const existingItems = Array.isArray(record.items) ? record.items : [];
  record.items = existingItems.map((item, index) => {
    const value = checks[String(index)];
    if (typeof value !== 'boolean') {
      return { ...item, isCorrect: null };
    }
    normalized[String(index)] = value;
    checked += 1;
    if (value) {
      correct += 1;
    }
    return { ...item, isCorrect: value };
  });
  record.selfChecks = normalized;
  record.correctCount = correct;
  record.accuracy = checked ? Math.round((correct / checked) * 100) : 0;
  await writeRecords(records);
  return listTests();
}

export async function deleteTests(ids: string[]): Promise<TestRecord[]> {
  const records = (await readRecords()).filter(
    (item) => !ids.includes(item.id),
  );
  await writeRecords(records);
  return listTests();
}

export async function getPausedTest(): Promise<PausedTest | null> {
  if (pausedCache !== undefined) {
    return pausedCache;
  }
  try {
    const raw = await readFile(pausedFile(), 'utf-8');
    pausedCache = JSON.parse(raw) as PausedTest;
  } catch {
    pausedCache = null;
  }
  return pausedCache;
}

export async function savePausedTest(test: PausedTest): Promise<void> {
  pausedCache = test;
  await writeFile(pausedFile(), JSON.stringify(test, null, 2), 'utf-8');
}

export async function clearPausedTest(): Promise<void> {
  pausedCache = null;
  await writeFile(pausedFile(), 'null', 'utf-8');
}
