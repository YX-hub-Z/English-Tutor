import { app } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GeneratedQuestion } from './questions';

export interface AttemptStats {
  count: number;
  totalTimeSeconds: number;
  totalAnswered: number;
  totalCorrect: number;
  accuracy: number;
  answers: Record<string, string>;
  perQuestion: Record<
    string,
    { answered: number; correct: number; optionCounts: Record<string, number> }
  >;
}

export interface QuestionSet {
  id: string;
  videoPath: string;
  videoName: string;
  mode: 'quiz' | 'reading';
  difficulty: string;
  name: string;
  favorite: boolean;
  difficultyHint?: string;
  generatedAt: number;
  passage?: string;
  questions: GeneratedQuestion[];
  exam: AttemptStats;
  review: AttemptStats;
}

let cache: QuestionSet[] | null = null;

function storeFile(): string {
  return path.join(app.getPath('userData'), 'question-sets.json');
}

function newAttempt(): AttemptStats {
  return {
    count: 0,
    totalTimeSeconds: 0,
    totalAnswered: 0,
    totalCorrect: 0,
    accuracy: 0,
    answers: {},
    perQuestion: {},
  };
}

async function readSets(): Promise<QuestionSet[]> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(storeFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const legacy = Array.isArray(parsed)
      ? (parsed as Array<QuestionSet & { stats?: unknown; sessions?: unknown }>)
      : [];
    cache = legacy.map((item) => ({
      ...item,
      exam: item.exam ?? newAttempt(),
      review: item.review ?? newAttempt(),
    }));
  } catch {
    cache = [];
  }
  return cache;
}

async function writeSets(sets: QuestionSet[]): Promise<void> {
  cache = sets;
  await writeFile(storeFile(), JSON.stringify(sets, null, 2), 'utf-8');
}

export async function listQuestionSets(): Promise<QuestionSet[]> {
  const sets = await readSets();
  return [...sets].sort((a, b) => b.generatedAt - a.generatedAt);
}

export async function saveQuestionSet(entry: {
  videoPath: string;
  videoName: string;
  mode: 'quiz' | 'reading';
  difficulty: string;
  difficultyHint?: string;
  passage?: string;
  questions: GeneratedQuestion[];
}): Promise<QuestionSet[]> {
  const sets = await readSets();
  const existingForVideo = sets.filter(
    (item) => item.videoPath === entry.videoPath,
  );
  const name = `第 ${existingForVideo.length + 1} 次 · ${
    entry.mode === 'reading' ? '阅读理解' : '练习题'
  }`;
  const set: QuestionSet = {
    id: randomUUID(),
    videoPath: entry.videoPath,
    videoName: entry.videoName,
    mode: entry.mode,
    difficulty: entry.difficulty,
    name,
    favorite: false,
    difficultyHint: entry.difficultyHint,
    generatedAt: Date.now(),
    passage: entry.passage,
    questions: entry.questions,
    exam: newAttempt(),
    review: newAttempt(),
  };
  sets.unshift(set);
  await writeSets(sets);
  return listQuestionSets();
}

export async function renameQuestionSet(
  id: string,
  name: string,
): Promise<QuestionSet[]> {
  const sets = await readSets();
  const set = sets.find((item) => item.id === id);
  if (set && name.trim()) {
    set.name = name.trim();
    await writeSets(sets);
  }
  return listQuestionSets();
}

export async function deleteQuestionSet(id: string): Promise<QuestionSet[]> {
  const sets = (await readSets()).filter((item) => item.id !== id);
  await writeSets(sets);
  return listQuestionSets();
}

export async function deleteQuestionSetsForVideos(
  videoPaths: string[],
): Promise<QuestionSet[]> {
  const sets = (await readSets()).filter(
    (item) => !videoPaths.includes(item.videoPath),
  );
  await writeSets(sets);
  return listQuestionSets();
}

export async function toggleQuestionSetFavorite(
  id: string,
): Promise<QuestionSet[]> {
  const sets = await readSets();
  const set = sets.find((item) => item.id === id);
  if (set) {
    set.favorite = !set.favorite;
    await writeSets(sets);
  }
  return listQuestionSets();
}

function applyAnswers(
  attempt: AttemptStats,
  questions: GeneratedQuestion[],
  answers: Record<string, string>,
): { answered: number; correct: number } {
  let answered = 0;
  let correct = 0;
  for (const question of questions) {
    const chosen = answers[String(question.id)];
    if (chosen === undefined || chosen === '') {
      continue;
    }
    answered += 1;
    const isCorrect = chosen === question.options[question.answer];
    if (isCorrect) {
      correct += 1;
    }
    const per = attempt.perQuestion[String(question.id)] ?? {
      answered: 0,
      correct: 0,
      optionCounts: {},
    };
    per.answered += 1;
    if (isCorrect) {
      per.correct += 1;
    }
    per.optionCounts[chosen] = (per.optionCounts[chosen] ?? 0) + 1;
    attempt.perQuestion[String(question.id)] = per;
  }
  return { answered, correct };
}

function refreshAccuracy(attempt: AttemptStats): void {
  attempt.accuracy = attempt.totalAnswered
    ? Math.round((attempt.totalCorrect / attempt.totalAnswered) * 100)
    : 0;
}

export async function recordExam(
  id: string,
  durationSeconds: number,
  answers: Record<string, string>,
): Promise<QuestionSet[]> {
  const sets = await readSets();
  const set = sets.find((item) => item.id === id);
  if (set && set.exam.count === 0) {
    const result = applyAnswers(set.exam, set.questions, answers);
    set.exam.count = 1;
    set.exam.totalTimeSeconds = Math.max(0, Math.round(durationSeconds));
    set.exam.totalAnswered = result.answered;
    set.exam.totalCorrect = result.correct;
    set.exam.answers = answers;
    refreshAccuracy(set.exam);
    await writeSets(sets);
  }
  return listQuestionSets();
}

export async function recordReview(
  id: string,
  durationSeconds: number,
  answers: Record<string, string>,
): Promise<QuestionSet[]> {
  const sets = await readSets();
  const set = sets.find((item) => item.id === id);
  if (set) {
    const result = applyAnswers(set.review, set.questions, answers);
    set.review.count += 1;
    set.review.totalTimeSeconds += Math.max(0, Math.round(durationSeconds));
    set.review.totalAnswered += result.answered;
    set.review.totalCorrect += result.correct;
    refreshAccuracy(set.review);
    await writeSets(sets);
  }
  return listQuestionSets();
}
