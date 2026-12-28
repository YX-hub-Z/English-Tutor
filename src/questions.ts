export interface QuestionLine {
  start: number;
  text: string;
}

export interface GeneratedQuestion {
  id: number;
  type: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  startTime: number;
  endTime: number;
}

export interface GeneratedExam {
  passage?: string;
  questions: GeneratedQuestion[];
  difficultyHint?: string;
}

export interface QuestionRequest {
  apiKey: string;
  baseUrl: string;
  model: string;
  difficulty: string;
  mode: 'quiz' | 'reading';
  avoid?: string[];
  lines: QuestionLine[];
}

const DIFFICULTY_RULES: Record<string, string> = {
  高中: '词汇以高考常见词为主；句子短、结构简单；题干直接；选项干扰明显。',
  四级: '词汇约4500范围；题干和选项句子平均不超过15词；表达直接明确；选项干扰适度；避免超纲生僻词，超纲词应改写为可理解表达或作为词汇题考点并给出中文提示。',
  六级: '词汇约6000范围；书面语和长难句更多；题干需要一定推理；选项干扰更含蓄。',
  考研英语一:
    '学术性强；长难句多；以主旨、推断、态度题为主；词汇和阅读深度要求高。',
  考研英语二: '偏学术但比英语一平实；重视细节和逻辑关系；长难句适中。',
  雅思: '贴近真实生活与学术场景；选项常用同义替换；题型灵活。',
  托福: '偏学术讲座风格；句子长、信息密度高；重视细节和推断。',
};

function difficultyRuleText(difficulty: string): string {
  return DIFFICULTY_RULES[difficulty] ?? '难度适中，题干和选项清晰直接。';
}

const MAX_TRANSCRIPT_CHARS = 12000;
const MAX_SAMPLE_STEP = 16;
const AI_TIMEOUT_MS = 120000;

function formatTranscript(lines: QuestionLine[]): string {
  return lines
    .map((line) => `[${line.start.toFixed(1)}s] ${line.text}`)
    .join('\n');
}

function buildTranscript(lines: QuestionLine[]): string {
  const full = formatTranscript(lines);
  if (full.length <= MAX_TRANSCRIPT_CHARS) {
    return full;
  }
  for (let step = 2; step <= MAX_SAMPLE_STEP; step += 1) {
    const sampled = lines.filter((_, index) => index % step === 0);
    const text = formatTranscript(sampled);
    if (text.length <= MAX_TRANSCRIPT_CHARS) {
      return text;
    }
  }
  let text = '';
  const sampled = lines.filter((_, index) => index % MAX_SAMPLE_STEP === 0);
  for (const line of sampled) {
    const next = `${text ? '\n' : ''}[${line.start.toFixed(1)}s] ${line.text}`;
    if (text.length + next.length > MAX_TRANSCRIPT_CHARS) {
      break;
    }
    text += next;
  }
  return text;
}

function buildQuizPrompt(
  lines: QuestionLine[],
  difficulty: string,
  avoid: string[],
): string {
  const avoidText = avoid.length
    ? `\n请尽量避免与以下已经出过的题目重复：\n${avoid
        .map((item) => `- ${item}`)
        .join('\n')}`
    : '';
  return `你是一位经验丰富的英语老师。请根据下面的视频英文台词出 5 道练习题。
难度要求：${difficulty}。请遵守以下规则：${difficultyRuleText(difficulty)}
题型分别覆盖：主旨题、细节题、推断题、词汇题、作者意图题。
要求：
1. 每题给出 4 个选项，编号 0-3 对应 A-D。
2. 用 answer 字段标出正确答案的选项序号（0-3）。
3. explanation 用中文写解析，并说明答案依据。
4. startTime 和 endTime 是该题依据的台词时间范围（秒），必须从下面的时间戳中选取。
5. 只输出一个 JSON 数组，不要输出任何其他文字或代码块标记。格式：
[{"type":"主旨题","question":"...","options":["...","...","...","..."],"answer":0,"explanation":"...","startTime":1.0,"endTime":4.0}]
${avoidText}

台词（时间戳单位是秒）：
${buildTranscript(lines)}`;
}

function buildReadingPrompt(
  lines: QuestionLine[],
  difficulty: string,
  avoid: string[],
): string {
  const avoidText = avoid.length
    ? `\n请尽量避免与以下已经出过的题目重复：\n${avoid
        .map((item) => `- ${item}`)
        .join('\n')}`
    : '';
  return `你是一位经验丰富的英语老师。请根据下面的视频英文台词，先把它归纳、整理成一篇完整的英文阅读理解短文（约 250-350 词）。
难度要求：${difficulty}。请遵守以下规则：${difficultyRuleText(difficulty)}
再根据这篇短文出 5 道选择题。
要求：
1. 短文内容必须来源于台词，不要编造外部信息。
2. 每道题给出 4 个选项，编号 0-3 对应 A-D，用 answer 标出正确答案序号。
3. explanation 用中文写解析。
4. startTime 和 endTime 是该题对应台词的时间范围（秒），必须从下面的时间戳中选取。
5. 只输出一个 JSON 对象，不要输出任何其他文字或代码块标记。格式：
{"passage":"...","questions":[{"type":"细节题","question":"...","options":["...","...","...","..."],"answer":0,"explanation":"...","startTime":1.0,"endTime":4.0}]}
${avoidText}

台词（时间戳单位是秒）：
${buildTranscript(lines)}`;
}

function parseAnswer(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(3, Math.trunc(value)));
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toUpperCase();
    if (/^[A-D]$/.test(trimmed)) {
      return trimmed.charCodeAt(0) - 65;
    }
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      return Math.max(0, Math.min(3, Math.trunc(numeric)));
    }
  }
  return 0;
}

function parseExam(content: string): GeneratedExam {
  const cleaned = content
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('[');
  const startBrace = cleaned.indexOf('{');
  let parsed: unknown;

  if (startBrace !== -1 && (start === -1 || startBrace < start)) {
    const end = cleaned.lastIndexOf('}');
    if (end === -1 || end <= startBrace) {
      throw new Error('AI 返回的内容不是有效的题目格式');
    }
    parsed = JSON.parse(cleaned.slice(startBrace, end + 1));
  } else {
    const end = cleaned.lastIndexOf(']');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('AI 返回的内容不是有效的题目格式');
    }
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  }

  const rawQuestions: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { questions?: unknown })?.questions)
      ? (parsed as { questions: unknown[] }).questions
      : [];
  const passage =
    !Array.isArray(parsed) &&
    typeof (parsed as { passage?: unknown })?.passage === 'string'
      ? (parsed as { passage: string }).passage
      : undefined;

  const questions = rawQuestions
    .filter(
      (item) =>
        item && typeof (item as { question?: unknown }).question === 'string',
    )
    .map((item, index) => {
      const q = item as {
        type?: unknown;
        question: string;
        options?: unknown;
        answer?: unknown;
        explanation?: unknown;
        startTime?: unknown;
        endTime?: unknown;
      };
      return {
        id: index + 1,
        type: String(q.type ?? '题目'),
        question: q.question,
        options: Array.isArray(q.options)
          ? q.options.map((option) => String(option))
          : [],
        answer: parseAnswer(q.answer),
        explanation: String(q.explanation ?? ''),
        startTime: Number(q.startTime) || 0,
        endTime: Number(q.endTime) || Number(q.startTime) || 0,
      };
    })
    .filter((item) => item.options.length >= 2);

  return { passage, questions };
}

function levelRank(level: string): number {
  if (level.includes('高中') || level.includes('高考')) {
    return 0;
  }
  if (level === 'CET4' || level.includes('四级')) {
    return 1;
  }
  if (level === 'CET6' || level.includes('六级')) {
    return 2;
  }
  if (level.includes('考研')) {
    return 3;
  }
  if (level === 'IELTS' || level.includes('雅思')) {
    return 4;
  }
  if (level === 'TOEFL' || level.includes('托福')) {
    return 5;
  }
  if (level.includes('GRE')) {
    return 6;
  }
  return -1;
}

function requestRank(difficulty: string): number {
  if (difficulty.includes('高中')) {
    return 0;
  }
  if (difficulty.includes('四级')) {
    return 1;
  }
  if (difficulty.includes('六级')) {
    return 2;
  }
  if (difficulty.includes('考研')) {
    return 3;
  }
  if (difficulty.includes('雅思')) {
    return 4;
  }
  if (difficulty.includes('托福')) {
    return 5;
  }
  return -1;
}

async function estimateDifficultyHint(
  difficulty: string,
  questions: GeneratedQuestion[],
): Promise<string | undefined> {
  const target = requestRank(difficulty);
  if (target < 0) {
    return undefined;
  }
  const words = new Set<string>();
  for (const question of questions) {
    const text = `${question.question} ${question.options.join(' ')}`;
    for (const word of text.match(/[A-Za-z']{3,}/g) ?? []) {
      words.add(word.toLowerCase());
      if (words.size >= 14) {
        break;
      }
    }
    if (words.size >= 14) {
      break;
    }
  }
  let maxRank = -1;
  let hits = 0;
  for (const word of words) {
    const entry = await lookupWord(word);
    if (!entry) {
      continue;
    }
    hits += 1;
    for (const level of entry.levels) {
      maxRank = Math.max(maxRank, levelRank(level));
    }
  }
  if (hits < 3 || maxRank < 0) {
    return undefined;
  }
  if (maxRank >= target + 2) {
    return `提示：当前视频素材难度偏高，生成的「${difficulty}」题目可能比标准更难，仅供参考。`;
  }
  if (maxRank <= target - 2) {
    return `提示：当前视频素材难度偏低，生成的「${difficulty}」题目可能比标准更简单，仅供参考。`;
  }
  return undefined;
}

export async function generateQuestions(
  request: QuestionRequest,
): Promise<GeneratedExam> {
  const baseUrl = request.baseUrl.replace(/\/+$/, '');
  const prompt =
    request.mode === 'reading'
      ? buildReadingPrompt(
          request.lines,
          request.difficulty,
          request.avoid ?? [],
        )
      : buildQuizPrompt(request.lines, request.difficulty, request.avoid ?? []);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${request.apiKey}`,
      },
      body: JSON.stringify({
        model: request.model,
        messages: [
          {
            role: 'system',
            content:
              '你只输出符合要求的 JSON，不要输出任何额外说明或 Markdown 代码块。',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.3,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('AI 出题超时，请检查网络或稍后重试');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`AI 调用失败（${response.status}）：${text.slice(0, 300)}`);
  }
  const data = await response.json();
  const content: unknown = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('AI 没有返回题目内容');
  }
  const exam = parseExam(content);
  if (exam.questions.length === 0) {
    throw new Error('AI 返回的内容无法解析为题目');
  }
  const difficultyHint = await estimateDifficultyHint(
    request.difficulty,
    exam.questions,
  );
  return { ...exam, difficultyHint };
}
import { lookupWord } from './dictionary';
