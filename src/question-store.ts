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

export function resetQuestionStoreCache(): void {
  cache = null;
}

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

function normalizeAttempt(
  raw: unknown,
  questions: GeneratedQuestion[],
): AttemptStats {
  const source =
    raw && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const rawPerQuestion =
    source.perQuestion && typeof source.perQuestion === 'object'
      ? (source.perQuestion as Record<string, unknown>)
      : {};
  const perQuestion: AttemptStats['perQuestion'] = {};

  for (const [questionId, value] of Object.entries(rawPerQuestion)) {
    const item =
      value && typeof value === 'object'
        ? (value as Record<string, unknown>)
        : ({} as Record<string, unknown>);
    const answered = Number(item.answered) || 0;
    const correct = Number(item.correct) || 0;
    const counts: Record<string, number> = {};
    const question = questions.find((q) => String(q.id) === questionId);

    if (item.optionCounts && typeof item.optionCounts === 'object') {
      for (const [option, count] of Object.entries(
        item.optionCounts as Record<string, unknown>,
      )) {
        if (typeof count === 'number' && count > 0) {
          counts[option] = Math.floor(count);
        }
      }
    } else if (item.wrongChoices && typeof item.wrongChoices === 'object') {
      for (const [key, count] of Object.entries(
        item.wrongChoices as Record<string, unknown>,
      )) {
        if (typeof count !== 'number' || count <= 0) {
          continue;
        }
        let optionText = String(key);
        if (question) {
          const index = /^[A-Da-d]$/.test(String(key))
            ? String(key).toUpperCase().charCodeAt(0) - 65
            : Number(key);
          if (Number.isInteger(index) && question.options[index]) {
            optionText = question.options[index];
          }
        }
        counts[optionText] = (counts[optionText] ?? 0) + Math.floor(count);
      }
      if (question && correct > 0) {
        const correctText = question.options[question.answer];
        if (correctText) {
          counts[correctText] = (counts[correctText] ?? 0) + correct;
        }
      }
    }

    perQuestion[questionId] = { answered, correct, optionCounts: counts };
  }

  const rawAnswers =
    source.answers && typeof source.answers === 'object'
      ? (source.answers as Record<string, unknown>)
      : {};
  const answers: Record<string, string> = {};
  for (const [questionId, value] of Object.entries(rawAnswers)) {
    const question = questions.find((q) => String(q.id) === questionId);
    if (typeof value === 'string') {
      answers[questionId] = value;
    } else if (
      typeof value === 'number' &&
      question &&
      question.options[value]
    ) {
      answers[questionId] = question.options[value];
    }
  }

  return {
    count: Number(source.count) || 0,
    totalTimeSeconds: Number(source.totalTimeSeconds) || 0,
    totalAnswered: Number(source.totalAnswered) || 0,
    totalCorrect: Number(source.totalCorrect) || 0,
    accuracy: Number(source.accuracy) || 0,
    answers,
    perQuestion,
  };
}

async function readSets(): Promise<QuestionSet[]> {
  if (cache) {
    return cache;
  }
  try {
    const raw = await readFile(storeFile(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? (parsed as Array<Partial<QuestionSet> & Record<string, unknown>>)
      : [];
    cache = list.map((item) => {
      const questions = Array.isArray(item.questions) ? item.questions : [];
      return {
        id: typeof item.id === 'string' ? item.id : randomUUID(),
        videoPath: String(item.videoPath ?? ''),
        videoName: String(item.videoName ?? ''),
        mode: item.mode === 'reading' ? 'reading' : 'quiz',
        difficulty: String(item.difficulty ?? ''),
        name:
          typeof item.name === 'string' && item.name ? item.name : '未命名题目',
        favorite: Boolean(item.favorite),
        difficultyHint:
          typeof item.difficultyHint === 'string'
            ? item.difficultyHint
            : undefined,
        generatedAt: Number(item.generatedAt) || Date.now(),
        passage: typeof item.passage === 'string' ? item.passage : undefined,
        questions,
        exam: normalizeAttempt(item.exam, questions),
        review: normalizeAttempt(item.review, questions),
      };
    });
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
    if (typeof chosen !== 'string' || chosen === '') {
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
    if (!per.optionCounts) {
      per.optionCounts = {};
    }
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
