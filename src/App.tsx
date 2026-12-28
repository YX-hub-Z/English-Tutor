import { useCallback, useEffect, useRef, useState } from 'react';
import { parseSubtitles, type SubtitleCue } from './subtitles';

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface VideoInfo {
  path: string;
  name: string;
  url: string;
  folder?: string;
}

interface SubtitleInfo {
  path: string;
  name: string;
  content: string;
  folder?: string;
}

interface LibraryEntry {
  path: string;
  name: string;
  lastOpenedAt: number;
}

interface DictionaryEntry {
  word: string;
  phonetic?: string;
  usPhonetic?: string;
  ukPhonetic?: string;
  audioUrl?: string;
  usAudio?: string;
  ukAudio?: string;
  chinese?: string;
  levels: string[];
  translations: { partOfSpeech: string; chinese: string }[];
  definitions: { partOfSpeech: string; definition: string; example?: string }[];
  phrases: { phrase: string; chinese: string }[];
  derivatives: { partOfSpeech: string; word: string; chinese: string }[];
  examples: { english: string; chinese: string }[];
}

interface GeneratedQuestion {
  id: number;
  type: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  startTime: number;
  endTime: number;
}

interface QuestionSet {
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
  exam: {
    count: number;
    totalTimeSeconds: number;
    totalAnswered: number;
    totalCorrect: number;
    accuracy: number;
    answers: Record<string, string>;
    perQuestion: Record<
      string,
      {
        answered: number;
        correct: number;
        optionCounts: Record<string, number>;
      }
    >;
  };
  review: {
    count: number;
    totalTimeSeconds: number;
    totalAnswered: number;
    totalCorrect: number;
    accuracy: number;
    perQuestion: Record<
      string,
      {
        answered: number;
        correct: number;
        optionCounts: Record<string, number>;
      }
    >;
  };
}

interface VocabularyEntry {
  word: string;
  phonetic?: string;
  usPhonetic?: string;
  ukPhonetic?: string;
  chinese?: string;
  levels: string[];
  status: 'learning' | 'mastered';
  addedAt: number;
  lastReviewAt?: number;
  reviewCount: number;
  lookupCount: number;
}

interface StudyStats {
  totalSeconds: number;
  daily: Record<string, number>;
  quiz: { answered: number; correct: number };
}

interface AppSettings {
  videoFolder: string;
  subtitleFolder: string;
  subtitleOutputFolder: string;
  askDefaultFolder: boolean;
  passColor: string;
  dataPath: string;
}

interface TestWrongWord {
  word: string;
  userAnswer: string;
  correctAnswer: string;
}

interface TestRecord {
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
  items: {
    word: string;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    isCorrect: boolean | null;
  }[];
  selfChecks?: Record<string, boolean>;
}

interface PausedTest {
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

type StudyStyle = 'relaxed' | 'standard' | 'strict';

interface AiSettings {
  provider: 'deepseek' | 'openai' | 'custom';
  apiKey: string;
  baseUrl: string;
  model: string;
}

const AI_PRESETS: Record<
  AiSettings['provider'],
  { baseUrl: string; model: string }
> = {
  deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { baseUrl: '', model: '' },
};

const THEMES = [
  { id: 'dark', name: '深色', swatch: '#111827' },
  { id: 'light', name: '浅色', swatch: '#f3f4f6' },
  { id: 'sepia', name: '护眼', swatch: '#f5efe4' },
  { id: 'cyber', name: '科技紫', swatch: '#12101f' },
] as const;

const PASS_COLORS = [
  { name: '蓝', value: '#2563eb' },
  { name: '红', value: '#dc2626' },
  { name: '绿', value: '#16a34a' },
  { name: '橙', value: '#f59e0b' },
  { name: '紫', value: '#7c3aed' },
  { name: '灰', value: '#6b7280' },
  { name: '克莱因蓝', value: '#002FA7' },
  { name: '茶玫瑰', value: '#F4C2C2' },
  { name: '乌木色', value: '#555D50' },
  { name: '蒂芙尼蓝', value: '#81D8D0' },
  { name: '勃艮第红', value: '#800020' },
  { name: '薄荷绿', value: '#98FF98' },
];

type ThemeName = (typeof THEMES)[number]['id'];

type SubtitleMode = 'en' | 'zh' | 'bilingual';

function todayKeyLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function buildStudyAdvice(
  style: StudyStyle,
  todayMin: number,
  totalMin: number,
  goal: number,
  accuracy: number | null,
  learning: number,
): string {
  if (style === 'relaxed') {
    return `今天已经学习 ${todayMin} 分钟，保持自己的节奏就很好，不用给自己压力。当前还有 ${learning} 个生词，想复习的时候随时点开生词本即可。`;
  }
  if (style === 'strict') {
    const remaining = Math.max(0, goal - todayMin);
    return `今日目标 ${goal} 分钟，已完成 ${todayMin} 分钟${remaining > 0 ? `，还差 ${remaining} 分钟` : '，已达标'}。${accuracy !== null ? `答题正确率 ${accuracy}%。` : ''}待复习生词 ${learning} 个，建议今天全部完成复习。`;
  }
  return `今天学习 ${todayMin} 分钟${accuracy !== null ? `，答题正确率 ${accuracy}%` : ''}，累计学习 ${totalMin} 分钟。建议保持每天至少 ${goal} 分钟，并安排复习 ${learning} 个生词。`;
}

function formatBytes(bytes: number): string {
  if (!bytes) {
    return '0 KB';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function dateKeyFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function renderZhDiff(user: string, correct: string) {
  const max = Math.max(user.length, correct.length);
  const nodes = [];
  for (let i = 0; i < max; i += 1) {
    const u = user[i] ?? '';
    const c = correct[i] ?? '';
    const wrong = u.toLowerCase() !== c.toLowerCase();
    nodes.push(
      <span key={i} className={wrong ? 'diff-wrong' : ''}>
        {u || '＿'}
      </span>,
    );
  }
  return <span>{nodes}</span>;
}

function CueText({
  text,
  onWordClick,
}: {
  text: string;
  onWordClick: (word: string) => void;
}) {
  const tokens = text.split(/\s+/);
  return (
    <span>
      {tokens.map((token, index) => {
        const word = token.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '');
        return (
          <span key={index}>
            {word ? (
              <span
                className="subtitle-word"
                onClick={() => onWordClick(word)}
                title="点击查看释义"
              >
                {token}
              </span>
            ) : (
              token
            )}
            {index < tokens.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </span>
  );
}

export default function App() {
  const [video, setVideo] = useState<VideoInfo | null>(null);
  const [subtitleName, setSubtitleName] = useState<string | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [currentCue, setCurrentCue] = useState<SubtitleCue | null>(null);
  const [srtPath, setSrtPath] = useState<string | null>(null);
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('bilingual');
  const [subtitleSize, setSubtitleSize] = useState<
    'small' | 'medium' | 'large'
  >(() => {
    const saved = localStorage.getItem('engtutor-subtitle-size');
    return saved === 'small' || saved === 'large' ? saved : 'medium';
  });
  const [error, setError] = useState<string | null>(null);
  const [asrRunning, setAsrRunning] = useState(false);
  const [asrStatus, setAsrStatus] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateProgress, setTranslateProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [lookup, setLookup] = useState<{
    word: string;
    data: DictionaryEntry | null;
  } | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [theme, setTheme] = useState<ThemeName>(() => {
    const saved = localStorage.getItem('engtutor-theme');
    return saved === 'light' || saved === 'sepia' || saved === 'cyber'
      ? saved
      : 'dark';
  });
  const [vocab, setVocab] = useState<VocabularyEntry[]>([]);
  const [vocabOpen, setVocabOpen] = useState(false);
  const [celebrateWord, setCelebrateWord] = useState<string | null>(null);
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [studyStyle, setStudyStyle] = useState<StudyStyle>(() => {
    const saved = localStorage.getItem('engtutor-study-style');
    return saved === 'relaxed' || saved === 'strict' ? saved : 'standard';
  });
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(() => {
    const saved = Number(localStorage.getItem('engtutor-daily-goal'));
    return Number.isFinite(saved) && saved > 0 ? saved : 30;
  });
  const [dueCount, setDueCount] = useState(0);
  const [reviewBanner, setReviewBanner] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [practiceListOpen, setPracticeListOpen] = useState(false);
  const [exercise, setExercise] = useState<{
    set: QuestionSet;
    mode: 'exam' | 'review';
  } | null>(null);
  const [exerciseAnswers, setExerciseAnswers] = useState<
    Record<number, string>
  >({});
  const [exerciseOptions, setExerciseOptions] = useState<
    Record<number, string[]>
  >({});
  const [exerciseFinished, setExerciseFinished] = useState(false);
  const [exerciseSeconds, setExerciseSeconds] = useState(0);
  const [exerciseRunning, setExerciseRunning] = useState(false);
  const [examAlbumPath, setExamAlbumPath] = useState<string | null>(null);
  const [reviewAlbumPath, setReviewAlbumPath] = useState<string | null>(null);
  const [examRecordSet, setExamRecordSet] = useState<QuestionSet | null>(null);
  const [renameTarget, setRenameTarget] = useState<QuestionSet | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [previewSet, setPreviewSet] = useState<QuestionSet | null>(null);
  const [selectedExamVideos, setSelectedExamVideos] = useState<string[]>([]);
  const [examEditMode, setExamEditMode] = useState(false);
  const [favoriteOpen, setFavoriteOpen] = useState(false);
  const [vocabTab, setVocabTab] = useState<
    'list' | 'wordlist' | 'stats' | 'tests'
  >('list');
  const [vocabDateStart, setVocabDateStart] = useState('');
  const [vocabDateEnd, setVocabDateEnd] = useState('');
  const [pausedTest, setPausedTest] = useState<PausedTest | null>(null);
  const [testSetupOpen, setTestSetupOpen] = useState(false);
  const [testMode, setTestMode] = useState<'zh2en' | 'en2zh'>('zh2en');
  const [testCount, setTestCount] = useState(10);
  const [testDateStart, setTestDateStart] = useState('');
  const [testDateEnd, setTestDateEnd] = useState('');
  const [activeTest, setActiveTest] = useState<{
    mode: 'zh2en' | 'en2zh';
    dateStart: string;
    dateEnd: string;
    plannedCount: number;
    words: string[];
    index: number;
    answers: { word: string; userAnswer: string }[];
    input: string;
  } | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dataSizes, setDataSizes] = useState<{
    library: number;
    vocabulary: number;
    questions: number;
    stats: number;
    tests: number;
    cache: number;
  } | null>(null);
  const [defaultFolderPrompt, setDefaultFolderPrompt] = useState<{
    kind: 'video' | 'subtitle';
    folder: string;
    dontAskAgain: boolean;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    resolve: (value: boolean) => void;
  } | null>(null);
  const [questionSetupOpen, setQuestionSetupOpen] = useState(false);
  const [questionDifficulty, setQuestionDifficulty] = useState('六级');
  const [questionMode, setQuestionMode] = useState<'quiz' | 'reading'>('quiz');
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => {
    try {
      const raw = localStorage.getItem('engtutor-ai-settings');
      if (raw) {
        return {
          ...({
            provider: 'deepseek',
            apiKey: '',
            ...AI_PRESETS.deepseek,
          } as AiSettings),
          ...(JSON.parse(raw) as Partial<AiSettings>),
        };
      }
    } catch {
      // Ignore and use defaults.
    }
    return {
      provider: 'deepseek',
      apiKey: '',
      ...AI_PRESETS.deepseek,
    };
  });
  const [popupPos, setPopupPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem('engtutor-lookup-pos');
      return raw
        ? (JSON.parse(raw) as { x: number; y: number })
        : { x: 24, y: 24 };
    } catch {
      return { x: 24, y: 24 };
    }
  });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const currentCueIdRef = useRef<number | null>(null);
  const translateReqRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const unsubscribeAsr = window.api.onAsrProgress((message) => {
      setAsrStatus(message);
    });
    const unsubscribeTranslate = window.api.onTranslateProgress((progress) => {
      setTranslateProgress(progress);
    });
    return () => {
      unsubscribeAsr();
      unsubscribeTranslate();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.api.onFullscreenChanged((fullscreen) => {
      setIsFullscreen(fullscreen);
    });
    const unsubscribeMax = window.api.onMaximizedChanged((value) => {
      setMaximized(value);
    });
    void window.api.isMaximized().then(setMaximized);
    return () => {
      unsubscribe();
      unsubscribeMax();
    };
  }, []);

  useEffect(() => {
    let dragging = false;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      const header = target?.closest('.modal-header');
      if (!header || target?.closest('button')) {
        return;
      }
      const card = header.closest('.modal-card') as HTMLElement | null;
      if (!card) {
        return;
      }
      const startX = event.clientX;
      const startY = event.clientY;
      const rect = card.getBoundingClientRect();
      const startLeft = rect.left;
      const startTop = rect.top;
      let moved = false;
      const onPointerMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 4) {
          return;
        }
        moved = true;
        dragging = true;
        card.style.position = 'fixed';
        card.style.left = `${startLeft + dx}px`;
        card.style.top = `${startTop + dy}px`;
        card.style.transform = 'none';
      };
      const onPointerUp = () => {
        if (moved) {
          const title = header.querySelector('strong')?.textContent ?? 'window';
          localStorage.setItem(
            `engtutor-modal-pos:${title}`,
            JSON.stringify({
              left: Math.round(parseFloat(card.style.left)),
              top: Math.round(parseFloat(card.style.top)),
            }),
          );
        }
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      };
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    };
    const onClickCapture = (event: MouseEvent) => {
      if (dragging) {
        event.stopPropagation();
        event.preventDefault();
        dragging = false;
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.classList.contains('modal-overlay')) {
        event.stopPropagation();
      }
    };
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof HTMLElement)) {
            continue;
          }
          const cards: HTMLElement[] = node.classList.contains('modal-card')
            ? [node]
            : Array.from(node.querySelectorAll<HTMLElement>('.modal-card'));
          for (const card of cards) {
            const title =
              card.querySelector('.modal-header strong')?.textContent ?? '';
            const saved = localStorage.getItem(`engtutor-modal-pos:${title}`);
            if (saved) {
              try {
                const pos = JSON.parse(saved) as {
                  left: number;
                  top: number;
                };
                card.style.position = 'fixed';
                card.style.left = `${pos.left}px`;
                card.style.top = `${pos.top}px`;
                card.style.transform = 'none';
              } catch {
                // Ignore.
              }
            }
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('click', onClickCapture, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('click', onClickCapture, true);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('engtutor-lookup-pos', JSON.stringify(popupPos));
  }, [popupPos]);

  useEffect(() => {
    localStorage.setItem('engtutor-ai-settings', JSON.stringify(aiSettings));
  }, [aiSettings]);

  useEffect(() => {
    localStorage.setItem('engtutor-subtitle-size', subtitleSize);
  }, [subtitleSize]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('engtutor-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--pass-color',
      settings?.passColor ?? '#2563eb',
    );
  }, [settings]);

  const loadLibrary = useCallback(async () => {
    try {
      const list = await window.api.listVideos();
      setLibrary(list);
      const map: Record<string, string> = {};
      await Promise.all(
        list.map(async (item) => {
          const url = await window.api.getVideoThumbnail(item.path);
          if (url) {
            map[item.path] = url;
          }
        }),
      );
      setThumbnails(map);
    } catch {
      // Ignore library loading errors.
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const loadQuestionSets = useCallback(async () => {
    try {
      setQuestionSets(await window.api.listQuestionSets());
    } catch {
      // Ignore loading errors.
    }
  }, []);

  useEffect(() => {
    void loadQuestionSets();
  }, [loadQuestionSets]);

  const loadVocab = useCallback(async () => {
    try {
      setVocab(await window.api.listVocab());
    } catch {
      // Ignore loading errors.
    }
  }, []);

  const loadStats = useCallback(async () => {
    try {
      setStats(await window.api.getStudyStats());
    } catch {
      // Ignore loading errors.
    }
  }, []);

  const loadDue = useCallback(async () => {
    try {
      const due = await window.api.getDueReview();
      setDueCount(due);
      setReviewBanner(due > 0);
    } catch {
      // Ignore loading errors.
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await window.api.getSettings());
    } catch {
      // Ignore loading errors.
    }
  }, []);

  const loadDataSizes = useCallback(async () => {
    try {
      setDataSizes(await window.api.getDataSizes());
    } catch {
      // Ignore.
    }
  }, []);

  const loadTestData = useCallback(async () => {
    try {
      setPausedTest(await window.api.getPausedTest());
    } catch {
      // Ignore.
    }
  }, []);

  useEffect(() => {
    void loadTestData();
  }, [loadTestData]);

  useEffect(() => {
    const available = vocab.filter((entry) => {
      const key = dateKeyFromTimestamp(entry.addedAt);
      return (
        (!testDateStart || key >= testDateStart) &&
        (!testDateEnd || key <= testDateEnd)
      );
    }).length;
    setTestCount(Math.max(1, available));
  }, [testDateStart, testDateEnd, vocab]);

  const confirmDefaultFolder = useCallback(async () => {
    if (!defaultFolderPrompt) {
      return;
    }
    try {
      await window.api.setSettings({
        ...(defaultFolderPrompt.kind === 'video'
          ? { videoFolder: defaultFolderPrompt.folder }
          : { subtitleFolder: defaultFolderPrompt.folder }),
        ...(defaultFolderPrompt.dontAskAgain
          ? { askDefaultFolder: false }
          : {}),
      });
      void loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDefaultFolderPrompt(null);
    }
  }, [defaultFolderPrompt, loadSettings]);

  const confirmNoRemindOnly = useCallback(async () => {
    try {
      await window.api.setSettings({ askDefaultFolder: false });
      void loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDefaultFolderPrompt(null);
    }
  }, [loadSettings]);

  const askConfirm = useCallback(
    (message: string, options?: { confirmLabel?: string; danger?: boolean }) =>
      new Promise<boolean>((resolve) => {
        setConfirmState({
          message,
          confirmLabel: options?.confirmLabel,
          danger: options?.danger,
          resolve,
        });
      }),
    [],
  );

  useEffect(() => {
    void loadVocab();
    void loadStats();
    void loadDue();
    void loadSettings();
  }, [loadVocab, loadStats, loadDue, loadSettings]);

  useEffect(() => {
    localStorage.setItem('engtutor-study-style', studyStyle);
  }, [studyStyle]);

  useEffect(() => {
    localStorage.setItem('engtutor-daily-goal', String(dailyGoalMinutes));
  }, [dailyGoalMinutes]);

  useEffect(() => {
    const timer = setInterval(() => {
      const el = videoRef.current;
      const isStudying =
        (el && video && !el.paused && !el.ended) ||
        lookup !== null ||
        exercise !== null;
      if (isStudying) {
        void window.api.addStudyTime(20).catch(() => undefined);
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [video, lookup, exercise]);

  useEffect(() => {
    if (!exerciseRunning) {
      return;
    }
    const timer = setInterval(() => {
      setExerciseSeconds((seconds) => seconds + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [exerciseRunning]);

  const resetSubtitles = useCallback(() => {
    translateReqRef.current += 1;
    setCues([]);
    setSubtitleName(null);
    setCurrentCue(null);
    setSrtPath(null);
    setLookup(null);
    setTranslating(false);
    setTranslateProgress(null);
    currentCueIdRef.current = null;
  }, []);

  const translateCurrentCues = useCallback(async (cuesList: SubtitleCue[]) => {
    const reqId = ++translateReqRef.current;
    const texts = cuesList.map((cue) => cue.text);
    setTranslating(true);
    setTranslateProgress(null);
    try {
      const translations = await window.api.translateCues(texts);
      if (reqId !== translateReqRef.current) {
        return;
      }
      setCues((prev) =>
        prev.map((cue, index) =>
          translations[index] ? { ...cue, zh: translations[index] } : cue,
        ),
      );
    } catch (err) {
      if (reqId === translateReqRef.current) {
        setError(
          `字幕翻译失败：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } finally {
      if (reqId === translateReqRef.current) {
        setTranslating(false);
        setTranslateProgress(null);
      }
    }
  }, []);

  const openVideo = useCallback(async () => {
    setError(null);
    try {
      const info = await window.api.openVideo();
      if (info) {
        setVideo(info);
        resetSubtitles();
        pendingSeekRef.current = 0;
        void loadLibrary();
        if (
          settings?.askDefaultFolder &&
          info.folder &&
          settings.videoFolder !== info.folder
        ) {
          setDefaultFolderPrompt({
            kind: 'video',
            folder: info.folder,
            dontAskAgain: false,
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [resetSubtitles, loadLibrary, settings, loadSettings]);

  const openVideoByPath = useCallback(
    async (videoPath: string) => {
      setError(null);
      try {
        const info = await window.api.openVideoByPath(videoPath);
        if (info) {
          setVideo({ path: info.path, name: info.name, url: info.url });
          resetSubtitles();
          pendingSeekRef.current = info.lastPosition ?? 0;
          if (info.subtitle) {
            const parsed = parseSubtitles(info.subtitle.content);
            if (parsed.length > 0) {
              setSubtitleName(info.subtitle.name);
              setCues(parsed);
              void translateCurrentCues(parsed);
            }
          }
          setLibraryOpen(false);
          void loadLibrary();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [resetSubtitles, loadLibrary, translateCurrentCues],
  );

  const removeVideo = useCallback(async (videoPath: string) => {
    try {
      setLibrary(await window.api.removeVideo(videoPath));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const openSubtitle = useCallback(async () => {
    if (!video) {
      setError('请先打开视频。');
      return;
    }
    setError(null);
    try {
      const info: SubtitleInfo | null = await window.api.openSubtitle();
      if (!info) {
        return;
      }
      const parsed = parseSubtitles(info.content);
      if (parsed.length === 0) {
        setError('没有从字幕文件里解析出内容，请确认是 .srt 或 .vtt 格式。');
        return;
      }
      resetSubtitles();
      setSubtitleName(info.name);
      setCues(parsed);
      void window.api.attachSubtitle(video.path, info.path, info.name);
      void translateCurrentCues(parsed);
      if (
        settings?.askDefaultFolder &&
        info.folder &&
        settings.subtitleFolder !== info.folder
      ) {
        setDefaultFolderPrompt({
          kind: 'subtitle',
          folder: info.folder,
          dontAskAgain: false,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [video, resetSubtitles, translateCurrentCues, settings, loadSettings]);

  const generateSubtitles = useCallback(async () => {
    if (!video) {
      return;
    }
    setError(null);
    if (!settings?.subtitleOutputFolder) {
      const choose = await askConfirm(
        '这是第一次生成字幕，请选择字幕保存文件夹。',
        { confirmLabel: '选择文件夹', danger: false },
      );
      if (!choose) {
        return;
      }
      const folder = await window.api.pickFolder();
      if (!folder) {
        return;
      }
      await window.api.setSettings({ subtitleOutputFolder: folder });
      void loadSettings();
    }
    setAsrRunning(true);
    setAsrStatus('准备生成字幕…');
    try {
      const result = await window.api.generateSubtitles(video.path);
      if (!result || result.cues.length === 0) {
        setError('没有从视频中识别出内容。');
        return;
      }
      setSubtitleName(result.name);
      setCues(result.cues);
      setSrtPath(result.srtPath);
      setCurrentCue(null);
      currentCueIdRef.current = null;
      setLookup(null);
      void window.api.attachSubtitle(video.path, result.srtPath, result.name);
      void translateCurrentCues(result.cues);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAsrRunning(false);
      setAsrStatus(null);
    }
  }, [video, translateCurrentCues, settings, loadSettings, askConfirm]);

  const handleWordClick = useCallback(async (word: string) => {
    setLookupLoading(true);
    setLookup({ word, data: null });
    try {
      const data = await window.api.lookupWord(word);
      setLookup({ word, data });
      const updated = await window.api.recordWordLookup(word);
      setVocab(updated as VocabularyEntry[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLookup(null);
    } finally {
      setLookupLoading(false);
    }
  }, []);

  const playAudio = useCallback((url: string) => {
    const audio = new Audio(url);
    audio.play().catch(() => undefined);
  }, []);

  const toggleWordSaved = useCallback(async () => {
    if (!lookup || !lookup.data) {
      return;
    }
    const data = lookup.data;
    try {
      const saved = vocab.some(
        (item) => item.word.toLowerCase() === lookup.word.toLowerCase(),
      );
      const updated = saved
        ? await window.api.removeVocab(lookup.word)
        : await window.api.addVocab({
            word: lookup.word,
            phonetic: data.phonetic,
            usPhonetic: data.usPhonetic,
            ukPhonetic: data.ukPhonetic,
            chinese: data.chinese ?? data.translations?.[0]?.chinese,
            levels: data.levels,
          });
      setVocab(updated as VocabularyEntry[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [lookup, vocab]);

  const toggleVocabStatus = useCallback(async (entry: VocabularyEntry) => {
    try {
      const next = entry.status === 'mastered' ? 'learning' : 'mastered';
      const updated = await window.api.updateVocabStatus(entry.word, next);
      setVocab(updated as VocabularyEntry[]);
      if (next === 'mastered') {
        setCelebrateWord(entry.word);
        window.setTimeout(() => setCelebrateWord(null), 700);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const removeVocabItem = useCallback(
    async (word: string) => {
      if (!(await askConfirm(`确定要从生词本删除「${word}」吗？`))) {
        return;
      }
      try {
        const updated = await window.api.removeVocab(word);
        setVocab(updated as VocabularyEntry[]);
        void loadDue();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [loadDue, askConfirm],
  );

  const syncSubtitle = useCallback(() => {
    const el = videoRef.current;
    if (!el) {
      return;
    }
    const time = el.currentTime;
    const cue =
      cues.find((item) => time >= item.start && time < item.end) ?? null;
    if (cue?.id !== currentCueIdRef.current) {
      currentCueIdRef.current = cue ? cue.id : null;
      setCurrentCue(cue);
    }
  }, [cues]);

  const handleTimeUpdate = useCallback(() => {
    syncSubtitle();
    const el = videoRef.current;
    if (!el || !video) {
      return;
    }
    const now = Date.now();
    if (now - lastSavedRef.current > 5000) {
      lastSavedRef.current = now;
      void window.api
        .updateVideoProgress(video.path, el.currentTime)
        .catch(() => undefined);
    }
  }, [syncSubtitle, video]);

  const handlePause = useCallback(() => {
    const el = videoRef.current;
    if (el && video) {
      void window.api
        .updateVideoProgress(video.path, el.currentTime)
        .catch(() => undefined);
    }
  }, [video]);

  const handleLoadedMetadata = useCallback(() => {
    const el = videoRef.current;
    if (el && pendingSeekRef.current != null && pendingSeekRef.current > 0) {
      el.currentTime = pendingSeekRef.current;
    }
    pendingSeekRef.current = null;
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      setIsFullscreen(await window.api.toggleFullscreen());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleProviderChange = useCallback((provider: string) => {
    const key = provider as AiSettings['provider'];
    setAiSettings((current) => ({
      ...current,
      provider: key,
      baseUrl: AI_PRESETS[key].baseUrl,
      model: AI_PRESETS[key].model,
    }));
  }, []);

  const handleGenerateQuestions = useCallback(() => {
    if (!video) {
      setError('请先打开视频。');
      return;
    }
    if (cues.length === 0) {
      setError('请先生成或导入字幕，才能出题。');
      return;
    }
    if (!aiSettings.apiKey.trim()) {
      setSettingsOpen(true);
      setError('请先在 AI 设置中填写 API Key。');
      return;
    }
    setError(null);
    setQuestionSetupOpen(true);
  }, [video, cues, aiSettings]);

  const startGenerateQuestions = useCallback(async () => {
    if (!video) {
      return;
    }
    const lines = cues.map((cue) => ({ start: cue.start, text: cue.text }));
    setQuestionSetupOpen(false);
    setError(null);
    setQuestionsLoading(true);
    try {
      const result = await window.api.generateQuestions({
        apiKey: aiSettings.apiKey.trim(),
        baseUrl: aiSettings.baseUrl,
        model: aiSettings.model,
        difficulty: questionDifficulty,
        mode: questionMode,
        avoid: questionSets
          .filter((set) => set.videoPath === video.path)
          .flatMap((set) => set.questions.map((question) => question.question)),
        lines,
      });
      await window.api.saveQuestionSet({
        videoPath: video.path,
        videoName: video.name,
        mode: questionMode,
        difficulty: questionDifficulty,
        difficultyHint: result.difficultyHint,
        passage: result.passage,
        questions: result.questions,
      });
      setQuestionSets(await window.api.listQuestionSets());
      setPracticeListOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuestionsLoading(false);
    }
  }, [video, cues, aiSettings, questionDifficulty, questionMode, questionSets]);

  const startExercise = useCallback(
    (set: QuestionSet, mode: 'exam' | 'review') => {
      let seconds = 0;
      let savedAnswers: Record<number, string> = {};
      let savedOptions: Record<number, string[]> = {};
      try {
        const saved = localStorage.getItem('engtutor-active-practice');
        if (saved) {
          const parsed = JSON.parse(saved) as {
            setId?: string;
            mode?: string;
            seconds?: number;
            answers?: Record<number, string>;
            options?: Record<number, string[]>;
          };
          if (parsed.setId === set.id && parsed.mode === mode) {
            seconds = parsed.seconds ?? 0;
            savedAnswers = parsed.answers ?? {};
            savedOptions = parsed.options ?? {};
          }
        }
      } catch {
        // Ignore corrupted saved practice.
      }
      const options: Record<number, string[]> = {};
      for (const question of set.questions) {
        const saved = savedOptions[question.id];
        const valid =
          Array.isArray(saved) &&
          saved.length === question.options.length &&
          saved.every((option) => question.options.includes(option));
        options[question.id] =
          mode === 'review'
            ? valid
              ? saved
              : shuffleArray(question.options)
            : valid
              ? saved
              : [...question.options];
      }
      setExercise({ set, mode });
      setExerciseAnswers(savedAnswers);
      setExerciseOptions(options);
      setExerciseFinished(false);
      setExerciseSeconds(seconds);
      setExerciseRunning(true);
      setReviewOpen(false);
      setPracticeListOpen(false);
      setExamAlbumPath(null);
      setReviewAlbumPath(null);
      setFavoriteOpen(false);
      setPreviewSet(null);
    },
    [],
  );

  const pauseExercise = useCallback(() => {
    if (!exercise) {
      return;
    }
    if (exerciseFinished) {
      setExerciseRunning(false);
      setExercise(null);
      return;
    }
    localStorage.setItem(
      'engtutor-active-practice',
      JSON.stringify({
        setId: exercise.set.id,
        mode: exercise.mode,
        seconds: exerciseSeconds,
        answers: exerciseAnswers,
        options: exerciseOptions,
      }),
    );
    setExerciseRunning(false);
    setExercise(null);
  }, [
    exercise,
    exerciseFinished,
    exerciseSeconds,
    exerciseAnswers,
    exerciseOptions,
  ]);

  const finishExercise = useCallback(async () => {
    if (!exercise) {
      return;
    }
    const seconds = exerciseSeconds;
    const answers = Object.fromEntries(
      Object.entries(exerciseAnswers),
    ) as Record<string, string>;
    setExerciseRunning(false);
    setExerciseFinished(true);
    try {
      const updated =
        exercise.mode === 'exam'
          ? await window.api.recordExam(exercise.set.id, seconds, answers)
          : await window.api.recordReview(exercise.set.id, seconds, answers);
      setQuestionSets(updated as QuestionSet[]);
      localStorage.removeItem('engtutor-active-practice');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [exercise, exerciseSeconds, exerciseAnswers]);

  const closeExercise = useCallback(() => {
    setExerciseRunning(false);
    setExercise(null);
  }, []);

  const handleExerciseAnswer = useCallback(
    (question: GeneratedQuestion, option: string) => {
      setExerciseAnswers((prev) => {
        if (prev[question.id] === option) {
          return prev;
        }
        void window.api
          .recordQuizAnswer(option === question.options[question.answer])
          .catch(() => undefined);
        return { ...prev, [question.id]: option };
      });
    },
    [],
  );

  const renameSet = useCallback((set: QuestionSet) => {
    setRenameTarget(set);
    setRenameValue(set.name);
  }, []);

  const confirmRename = useCallback(async () => {
    if (!renameTarget || !renameValue.trim()) {
      return;
    }
    try {
      const updated = await window.api.renameQuestionSet(
        renameTarget.id,
        renameValue.trim(),
      );
      setQuestionSets(updated as QuestionSet[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRenameTarget(null);
    }
  }, [renameTarget, renameValue]);

  const deleteSet = useCallback(async (id: string) => {
    if (!(await askConfirm('确定要删除这套题吗？删除后不可恢复。'))) {
      return;
    }
    try {
      const updated = await window.api.deleteQuestionSet(id);
      setQuestionSets(updated as QuestionSet[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const toggleFavorite = useCallback(async (id: string) => {
    try {
      const updated = await window.api.toggleQuestionSetFavorite(id);
      setQuestionSets(updated as QuestionSet[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const vocabInRange = useCallback(
    (start: string, end: string) => {
      return vocab.filter((entry) => {
        const key = dateKeyFromTimestamp(entry.addedAt);
        return (!start || key >= start) && (!end || key <= end);
      });
    },
    [vocab],
  );

  const beginTest = useCallback(async () => {
    if (testDateStart && testDateEnd && testDateStart > testDateEnd) {
      setError('开始日期不能晚于结束日期。');
      return;
    }
    const pool = vocabInRange(testDateStart, testDateEnd);
    if (pool.length === 0) {
      setError('所选日期范围内没有生词。');
      return;
    }
    if (
      pausedTest &&
      !(await askConfirm('存在未完成的测试，开启新测试将删除它。继续吗？'))
    ) {
      return;
    }
    const planned = Math.max(1, Math.min(testCount, pool.length));
    if (planned !== testCount) {
      setTestCount(planned);
    }
    const words = shuffle(pool)
      .slice(0, planned)
      .map((entry) => entry.word);
    await window.api.clearPausedTest();
    setActiveTest({
      mode: testMode,
      dateStart: testDateStart,
      dateEnd: testDateEnd,
      plannedCount: words.length,
      words,
      index: 0,
      answers: [],
      input: '',
    });
    setTestSetupOpen(false);
  }, [
    vocabInRange,
    pausedTest,
    testDateStart,
    testDateEnd,
    testCount,
    testMode,
  ]);

  const finishTest = useCallback(
    async (
      early: boolean,
      providedAnswers?: { word: string; userAnswer: string }[],
    ) => {
      if (!activeTest) {
        return;
      }
      const answers = providedAnswers ?? activeTest.answers;
      let correct = 0;
      const wrongWords: TestWrongWord[] = [];
      const items: {
        word: string;
        prompt: string;
        userAnswer: string;
        correctAnswer: string;
        isCorrect: boolean | null;
      }[] = [];
      for (const answer of answers) {
        const entry = vocab.find(
          (item) => item.word.toLowerCase() === answer.word.toLowerCase(),
        );
        const correctAnswer =
          activeTest.mode === 'zh2en' ? answer.word : (entry?.chinese ?? '');
        const prompt =
          activeTest.mode === 'zh2en' ? (entry?.chinese ?? '') : answer.word;
        const isCorrect =
          activeTest.mode === 'zh2en'
            ? answer.userAnswer.trim().toLowerCase() ===
              answer.word.trim().toLowerCase()
            : null;
        items.push({
          word: answer.word,
          prompt,
          userAnswer: answer.userAnswer,
          correctAnswer,
          isCorrect,
        });
        if (isCorrect === true) {
          correct += 1;
        } else if (isCorrect === false) {
          wrongWords.push({
            word: answer.word,
            userAnswer: answer.userAnswer,
            correctAnswer,
          });
        }
      }
      const record = {
        mode: activeTest.mode,
        dateStart: activeTest.dateStart,
        dateEnd: activeTest.dateEnd,
        plannedCount: activeTest.plannedCount,
        completedCount: answers.length,
        correctCount: correct,
        accuracy:
          activeTest.mode === 'zh2en' && answers.length
            ? Math.round((correct / answers.length) * 100)
            : 0,
        status: early ? ('unfinished' as const) : ('completed' as const),
        wrongWords,
        items,
      };
      await window.api.saveTest(record);
      void window.api.openStandalone('report');
      setActiveTest(null);
      await window.api.clearPausedTest();
      void loadTestData();
    },
    [activeTest, vocab, loadTestData],
  );

  const handleTestNext = useCallback(() => {
    if (!activeTest) {
      return;
    }
    const currentWord = activeTest.words[activeTest.index];
    const answers = [
      ...activeTest.answers,
      { word: currentWord, userAnswer: activeTest.input },
    ];
    if (activeTest.index + 1 >= activeTest.words.length) {
      void finishTest(false, answers);
    } else {
      setActiveTest({
        ...activeTest,
        answers,
        index: activeTest.index + 1,
        input: '',
      });
    }
  }, [activeTest, finishTest]);

  const pauseActiveTest = useCallback(async () => {
    if (!activeTest) {
      return;
    }
    await window.api.savePausedTest({
      mode: activeTest.mode,
      dateStart: activeTest.dateStart,
      dateEnd: activeTest.dateEnd,
      plannedCount: activeTest.plannedCount,
      words: activeTest.words,
      currentIndex: activeTest.index,
      answers: activeTest.answers,
      input: activeTest.input,
      startedAt: Date.now(),
    });
    setActiveTest(null);
    setError('已暂停测试，可在生词本的「检测」中继续。');
    void loadTestData();
  }, [activeTest, loadTestData]);

  const resumePausedTest = useCallback(async () => {
    if (!pausedTest) {
      return;
    }
    setActiveTest({
      mode: pausedTest.mode,
      dateStart: pausedTest.dateStart,
      dateEnd: pausedTest.dateEnd,
      plannedCount: pausedTest.plannedCount,
      words: pausedTest.words,
      index: pausedTest.currentIndex,
      answers: pausedTest.answers,
      input: pausedTest.input ?? '',
    });
    await window.api.clearPausedTest();
    setPausedTest(null);
  }, [pausedTest]);

  const deleteSelectedExamVideos = useCallback(async () => {
    if (selectedExamVideos.length === 0) {
      return;
    }
    if (
      !(await askConfirm('确定要删除所选视频下的所有题目吗？删除后不可恢复。'))
    ) {
      return;
    }
    try {
      const updated =
        await window.api.deleteVideoQuestionSetsBulk(selectedExamVideos);
      setQuestionSets(updated as QuestionSet[]);
      setSelectedExamVideos([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [selectedExamVideos]);

  const onPopupPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest('button')) {
        return;
      }
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        origX: popupPos.x,
        origY: popupPos.y,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [popupPos],
  );

  const onPopupPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      setPopupPos({
        x: drag.origX + event.clientX - drag.startX,
        y: drag.origY + event.clientY - drag.startY,
      });
    },
    [],
  );

  const onPopupPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        dragRef.current = null;
      }
    },
    [],
  );

  const renderSubtitle = () => {
    if (!currentCue) {
      return (
        <p className="subtitle-hint">
          {cues.length === 0
            ? '还没有字幕：可点「打开字幕」导入文件，或点「生成字幕」自动识别'
            : '当前时间点没有对应字幕'}
        </p>
      );
    }
    const zh = currentCue.zh;
    if (subtitleMode === 'zh') {
      return (
        <p className="subtitle-text subtitle-zh">
          {zh ?? (
            <CueText text={currentCue.text} onWordClick={handleWordClick} />
          )}
        </p>
      );
    }
    if (subtitleMode === 'bilingual') {
      return (
        <div className="subtitle-bilingual">
          <p className="subtitle-text">
            <CueText text={currentCue.text} onWordClick={handleWordClick} />
          </p>
          {zh ? <p className="subtitle-zh">{zh}</p> : null}
        </div>
      );
    }
    return (
      <p className="subtitle-text">
        <CueText text={currentCue.text} onWordClick={handleWordClick} />
      </p>
    );
  };

  return (
    <div className="app">
      {!isFullscreen ? (
        <div className="titlebar">
          <div className="titlebar-title">English Tutor</div>
          <div className="titlebar-controls">
            <button
              type="button"
              className="win-btn"
              title="最小化"
              onClick={() => void window.api.minimizeWindow()}
            >
              —
            </button>
            <button
              type="button"
              className="win-btn"
              title="最大化"
              onClick={() =>
                void window.api.toggleMaximize().then(setMaximized)
              }
            >
              {maximized ? '❐' : '□'}
            </button>
            <button
              type="button"
              className="win-btn win-close"
              title="关闭"
              onClick={() => void window.api.closeWindow()}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
      {!isFullscreen ? (
        <header className="app-header">
          <h1>English Tutor</h1>
          <div className="header-actions">
            <button type="button" onClick={openVideo}>
              打开视频
            </button>
            <button type="button" onClick={openSubtitle}>
              打开字幕
            </button>
            <button
              type="button"
              disabled={!video || asrRunning}
              onClick={generateSubtitles}
            >
              {asrRunning ? '生成中…' : '生成字幕'}
            </button>
            <button
              type="button"
              className="primary-action"
              disabled={!video || questionsLoading}
              onClick={handleGenerateQuestions}
            >
              {questionsLoading ? '出题中…' : '出题'}
            </button>
            <button type="button" onClick={() => setPracticeListOpen(true)}>
              题目考试
            </button>
            <button type="button" onClick={() => setReviewOpen(true)}>
              题目复习
            </button>
            <button
              type="button"
              className="header-last"
              onClick={() => {
                setSettingsOpen(true);
                void loadDataSizes();
              }}
              title="设置"
            >
              ⚙ 设置
            </button>
            <button
              type="button"
              onClick={() => setLibraryOpen((value) => !value)}
            >
              视频库
            </button>
            <button type="button" onClick={() => setVocabOpen(true)}>
              生词本
            </button>
            <button type="button" onClick={() => setStatsOpen(true)}>
              学习记录
            </button>
            <button type="button" onClick={toggleFullscreen}>
              {isFullscreen ? '退出全屏' : '全屏'}
            </button>
          </div>
        </header>
      ) : null}

      {reviewBanner && !isFullscreen ? (
        <div className="review-banner">
          <span>还有 {dueCount} 个单词未过，点一下去复习吧。</span>
          <button
            type="button"
            onClick={() => {
              setReviewBanner(false);
              setVocabOpen(true);
            }}
          >
            去复习
          </button>
          <button
            type="button"
            className="banner-close"
            onClick={() => setReviewBanner(false)}
          >
            ×
          </button>
        </div>
      ) : null}

      <main className="app-main">
        {video ? (
          <>
            <div className="video-stage">
              <video
                ref={videoRef}
                className="video-player"
                src={video.url}
                controls
                autoPlay
                onLoadedMetadata={handleLoadedMetadata}
                onTimeUpdate={handleTimeUpdate}
                onSeeked={syncSubtitle}
                onPause={handlePause}
              />
              {lookup ? (
                <div
                  className="lookup-popup"
                  style={{ left: popupPos.x, top: popupPos.y }}
                >
                  <div
                    className="lookup-drag-header"
                    onPointerDown={onPopupPointerDown}
                    onPointerMove={onPopupPointerMove}
                    onPointerUp={onPopupPointerUp}
                  >
                    <strong>{lookup.word}</strong>
                    <button
                      type="button"
                      className="star-btn"
                      onClick={toggleWordSaved}
                      title={
                        vocab.some(
                          (item) =>
                            item.word.toLowerCase() ===
                            lookup.word.toLowerCase(),
                        )
                          ? '取消收藏'
                          : '收藏到生词本'
                      }
                    >
                      {vocab.some(
                        (item) =>
                          item.word.toLowerCase() === lookup.word.toLowerCase(),
                      )
                        ? '★'
                        : '☆'}
                    </button>
                    <button
                      type="button"
                      className="lookup-close"
                      onClick={() => setLookup(null)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="lookup-body">
                    {lookupLoading ? (
                      <p className="lookup-loading">查询中…</p>
                    ) : null}
                    {!lookupLoading && !lookup.data ? (
                      <p className="lookup-loading">没有找到该单词的解释</p>
                    ) : null}
                    {lookup.data ? (
                      <>
                        <div className="phonetics-row">
                          {lookup.data.ukPhonetic ? (
                            <div className="phonetic-item">
                              <span className="phonetic-label">英</span>
                              <span className="phonetic">
                                /{lookup.data.ukPhonetic}/
                              </span>
                              {lookup.data.ukAudio ? (
                                <button
                                  type="button"
                                  className="audio-btn"
                                  onClick={() =>
                                    playAudio(lookup.data!.ukAudio!)
                                  }
                                >
                                  🔊
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                          {lookup.data.usPhonetic ? (
                            <div className="phonetic-item">
                              <span className="phonetic-label">美</span>
                              <span className="phonetic">
                                /{lookup.data.usPhonetic}/
                              </span>
                              {lookup.data.usAudio ? (
                                <button
                                  type="button"
                                  className="audio-btn"
                                  onClick={() =>
                                    playAudio(lookup.data!.usAudio!)
                                  }
                                >
                                  🔊
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                          {!lookup.data.ukPhonetic &&
                          !lookup.data.usPhonetic &&
                          lookup.data.phonetic ? (
                            <div className="phonetic-item">
                              <span className="phonetic">
                                /{lookup.data.phonetic}/
                              </span>
                              {lookup.data.audioUrl ? (
                                <button
                                  type="button"
                                  className="audio-btn"
                                  onClick={() =>
                                    playAudio(lookup.data!.audioUrl!)
                                  }
                                >
                                  🔊
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        {lookup.data.levels.length > 0 ? (
                          <div className="lookup-section">
                            <div className="lookup-section-title">考试范围</div>
                            <div className="lookup-levels">
                              {lookup.data.levels.map((level) => (
                                <span className="level-badge" key={level}>
                                  {level}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}
                        {lookup.data.chinese &&
                        lookup.data.translations.length === 0 ? (
                          <p className="lookup-chinese">
                            {lookup.data.chinese}
                          </p>
                        ) : null}
                        {lookup.data.translations.length > 0 ? (
                          <div className="lookup-section">
                            <div className="lookup-section-title">中文释义</div>
                            {lookup.data.translations.map((item, index) => (
                              <p className="lookup-trans" key={index}>
                                {item.partOfSpeech ? (
                                  <span className="lookup-part">
                                    {item.partOfSpeech}.
                                  </span>
                                ) : null}{' '}
                                {item.chinese}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {lookup.data.phrases.length > 0 ? (
                          <div className="lookup-section">
                            <div className="lookup-section-title">常用短语</div>
                            {lookup.data.phrases
                              .slice(0, 6)
                              .map((item, index) => (
                                <p className="lookup-phrase" key={index}>
                                  {item.phrase}：{item.chinese}
                                </p>
                              ))}
                          </div>
                        ) : null}
                        {lookup.data.derivatives.length > 0 ? (
                          <div className="lookup-section">
                            <div className="lookup-section-title">派生词</div>
                            {lookup.data.derivatives.map((item, index) => (
                              <p className="lookup-phrase" key={index}>
                                <span className="lookup-part">
                                  {item.partOfSpeech}.
                                </span>{' '}
                                {item.word}：{item.chinese}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {lookup.data.examples.length > 0 ? (
                          <div className="lookup-section">
                            <div className="lookup-section-title">双语例句</div>
                            {lookup.data.examples
                              .slice(0, 3)
                              .map((item, index) => (
                                <div
                                  className="lookup-example-block"
                                  key={index}
                                >
                                  <div>{item.english}</div>
                                  <div className="lookup-example">
                                    {item.chinese}
                                  </div>
                                </div>
                              ))}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="subtitle-bar">
              {!isFullscreen ? (
                <div className="subtitle-controls">
                  <span className="video-meta">
                    正在学习：{video.name}
                    {subtitleName ? ` · 字幕：${subtitleName}` : ''}
                  </span>
                  <span className="control-right">
                    {asrStatus ? (
                      <span className="asr-status">{asrStatus}</span>
                    ) : null}
                    {translating && translateProgress ? (
                      <span className="asr-status">
                        翻译字幕中 {translateProgress.done}/
                        {translateProgress.total}
                      </span>
                    ) : null}
                    <div className="mode-toggle">
                      <button
                        type="button"
                        className={subtitleSize === 'small' ? 'active' : ''}
                        onClick={() => setSubtitleSize('small')}
                      >
                        小
                      </button>
                      <button
                        type="button"
                        className={subtitleSize === 'medium' ? 'active' : ''}
                        onClick={() => setSubtitleSize('medium')}
                      >
                        中
                      </button>
                      <button
                        type="button"
                        className={subtitleSize === 'large' ? 'active' : ''}
                        onClick={() => setSubtitleSize('large')}
                      >
                        大
                      </button>
                    </div>
                    <div className="mode-toggle">
                      <button
                        type="button"
                        className={subtitleMode === 'en' ? 'active' : ''}
                        onClick={() => setSubtitleMode('en')}
                      >
                        英文
                      </button>
                      <button
                        type="button"
                        className={subtitleMode === 'zh' ? 'active' : ''}
                        onClick={() => setSubtitleMode('zh')}
                      >
                        中文
                      </button>
                      <button
                        type="button"
                        className={subtitleMode === 'bilingual' ? 'active' : ''}
                        onClick={() => setSubtitleMode('bilingual')}
                      >
                        中英
                      </button>
                    </div>
                  </span>
                </div>
              ) : null}
              <div className={`subtitle-panel subtitle-size-${subtitleSize}`}>
                {renderSubtitle()}
              </div>
            </div>
            {!isFullscreen && srtPath ? (
              <div className="srt-path">字幕已保存到：{srtPath}</div>
            ) : null}
          </>
        ) : (
          <div className="empty-state">
            <p>还没有打开视频</p>
            <button type="button" onClick={openVideo}>
              选择本地英语视频
            </button>
            {library.length > 0 ? (
              <div className="recent-list">
                <div className="recent-title">最近观看</div>
                {library.map((item) => (
                  <button
                    type="button"
                    className="recent-item"
                    key={item.path}
                    onClick={() => openVideoByPath(item.path)}
                    title={item.path}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {error ? <div className="error">{error}</div> : null}
      </main>

      {isFullscreen ? (
        <button
          type="button"
          className="immersive-exit"
          onClick={toggleFullscreen}
        >
          退出全屏
        </button>
      ) : null}

      {libraryOpen ? (
        <div className="modal-overlay" onClick={() => setLibraryOpen(false)}>
          <div
            className="modal-card library-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>视频库</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setLibraryOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {library.length === 0 ? (
                <p className="lookup-loading">还没有观看记录</p>
              ) : (
                <div className="library-grid">
                  {library.map((item) => (
                    <div
                      className="library-card"
                      key={item.path}
                      onClick={() => openVideoByPath(item.path)}
                    >
                      <div className="library-cover">
                        {thumbnails[item.path] ? (
                          <img src={thumbnails[item.path]} alt={item.name} />
                        ) : (
                          <div className="library-cover-placeholder">视频</div>
                        )}
                        <button
                          type="button"
                          className="library-card-remove"
                          onClick={(event) => {
                            event.stopPropagation();
                            removeVideo(item.path);
                          }}
                          title="从视频库移除"
                        >
                          ×
                        </button>
                      </div>
                      <div className="library-card-name" title={item.path}>
                        {item.name}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {vocabOpen ? (
        <div className="modal-overlay" onClick={() => setVocabOpen(false)}>
          <div
            className="modal-card vocab-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>生词本</strong>
              <div className="modal-header-actions">
                <button
                  type="button"
                  className="lookup-close"
                  onClick={() => setVocabOpen(false)}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="vocab-tabs">
              {[
                ['list', '列表'],
                ['wordlist', '单词表'],
                ['stats', '日期统计'],
                ['tests', '检测'],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className={vocabTab === key ? 'active' : ''}
                  onClick={() => {
                    if (key === 'wordlist') {
                      localStorage.setItem(
                        'engtutor-wordlist-range',
                        JSON.stringify({
                          start: vocabDateStart,
                          end: vocabDateEnd,
                        }),
                      );
                      void window.api.openStandalone('wordlist');
                    } else {
                      setVocabTab(key as typeof vocabTab);
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="modal-body">
              {vocabTab === 'list' ? (
                vocab.length === 0 ? (
                  <p className="lookup-loading">
                    还没有生词。点字幕里的单词，在释义小窗点「收藏到生词本」即可加入。
                  </p>
                ) : (
                  <>
                    <div className="vocab-summary">
                      {(() => {
                        const filtered = vocabInRange(
                          vocabDateStart,
                          vocabDateEnd,
                        );
                        const mastered = filtered.filter(
                          (item) => item.status === 'mastered',
                        ).length;
                        return `共 ${filtered.length} 个 · 已过 ${mastered} · 未过 ${filtered.length - mastered}`;
                      })()}
                    </div>
                    <div className="vocab-filter">
                      <input
                        type="date"
                        value={vocabDateStart}
                        onChange={(event) =>
                          setVocabDateStart(event.target.value)
                        }
                      />
                      <span>至</span>
                      <input
                        type="date"
                        value={vocabDateEnd}
                        onChange={(event) =>
                          setVocabDateEnd(event.target.value)
                        }
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setVocabDateStart('');
                          setVocabDateEnd('');
                        }}
                      >
                        全部
                      </button>
                    </div>
                    <div className="vocab-list">
                      {vocabInRange(vocabDateStart, vocabDateEnd).map(
                        (entry) => (
                          <div className="vocab-item" key={entry.word}>
                            <div className="vocab-main">
                              <div className="vocab-word">{entry.word}</div>
                              <div className="vocab-phonetics">
                                {entry.ukPhonetic ? (
                                  <span className="phonetic-group">
                                    英/{entry.ukPhonetic}/
                                    <button
                                      type="button"
                                      className="audio-btn"
                                      onClick={() =>
                                        playAudio(
                                          `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(entry.word)}&type=1`,
                                        )
                                      }
                                    >
                                      🔊
                                    </button>
                                  </span>
                                ) : null}
                                {entry.usPhonetic ? (
                                  <span className="phonetic-group">
                                    美/{entry.usPhonetic}/
                                    <button
                                      type="button"
                                      className="audio-btn"
                                      onClick={() =>
                                        playAudio(
                                          `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(entry.word)}&type=2`,
                                        )
                                      }
                                    >
                                      🔊
                                    </button>
                                  </span>
                                ) : entry.phonetic ? (
                                  <>
                                    <span className="phonetic-group">
                                      英/{entry.phonetic}/
                                      <button
                                        type="button"
                                        className="audio-btn"
                                        onClick={() =>
                                          playAudio(
                                            `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(entry.word)}&type=1`,
                                          )
                                        }
                                      >
                                        🔊
                                      </button>
                                    </span>
                                    <span className="phonetic-group">
                                      美/{entry.phonetic}/
                                      <button
                                        type="button"
                                        className="audio-btn"
                                        onClick={() =>
                                          playAudio(
                                            `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(entry.word)}&type=2`,
                                          )
                                        }
                                      >
                                        🔊
                                      </button>
                                    </span>
                                  </>
                                ) : null}
                              </div>
                              {entry.chinese ? (
                                <div className="vocab-chinese">
                                  {entry.chinese}
                                </div>
                              ) : null}
                              {entry.levels.length > 0 ? (
                                <div className="lookup-levels">
                                  {entry.levels.map((level) => (
                                    <span className="level-badge" key={level}>
                                      {level}
                                    </span>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                            <div className="vocab-actions">
                              <button
                                className={`pass-btn${
                                  entry.status === 'mastered' ? ' passed' : ''
                                }${celebrateWord === entry.word ? ' pop' : ''}`}
                                type="button"
                                onClick={() => toggleVocabStatus(entry)}
                              >
                                过
                              </button>
                              <button
                                type="button"
                                className="library-remove vocab-remove"
                                onClick={() => removeVocabItem(entry.word)}
                              >
                                ×
                              </button>
                            </div>
                            <div className="vocab-footer">
                              <span>{dateKeyFromTimestamp(entry.addedAt)}</span>
                              <span>点击 {entry.lookupCount} 次</span>
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                  </>
                )
              ) : vocabTab === 'stats' ? (
                <div className="date-stats">
                  {(() => {
                    const map = new Map<string, number>();
                    for (const entry of vocab) {
                      const key = dateKeyFromTimestamp(entry.addedAt);
                      map.set(key, (map.get(key) ?? 0) + 1);
                    }
                    const dates = Array.from(map.entries()).sort((a, b) =>
                      b[0].localeCompare(a[0]),
                    );
                    return dates.length === 0 ? (
                      <p className="lookup-loading">还没有生词。</p>
                    ) : (
                      dates.map(([date, count]) => (
                        <button
                          type="button"
                          className="album-item"
                          key={date}
                          onClick={() => {
                            setVocabDateStart(date);
                            setVocabDateEnd(date);
                            setVocabTab('list');
                          }}
                        >
                          <div className="album-info">
                            <div className="review-name">{date}</div>
                          </div>
                          <span className="lookup-example">{count} 个</span>
                        </button>
                      ))
                    );
                  })()}
                </div>
              ) : (
                <div className="tests-tab">
                  {pausedTest ? (
                    <div className="paused-card">
                      <div className="review-name">未完成的检测</div>
                      <div className="lookup-example">
                        {pausedTest.mode === 'zh2en' ? '汉译英' : '英译汉'} ·
                        已做 {pausedTest.answers.length} /{' '}
                        {pausedTest.plannedCount}
                      </div>
                      <button
                        type="button"
                        className="primary-action"
                        onClick={resumePausedTest}
                      >
                        继续
                      </button>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="primary-action"
                    onClick={() => setTestSetupOpen(true)}
                  >
                    开始检测
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.api.openStandalone('report')}
                  >
                    查看报告
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {statsOpen ? (
        <div className="modal-overlay" onClick={() => setStatsOpen(false)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>学习记录</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setStatsOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {stats ? (
                <>
                  <div className="stats-grid">
                    <div className="stat-card">
                      <div className="stat-value">
                        {Math.round((stats.daily[todayKeyLocal()] ?? 0) / 60)}
                      </div>
                      <div className="stat-label">今日分钟</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-value">
                        {Math.round(stats.totalSeconds / 60)}
                      </div>
                      <div className="stat-label">累计分钟</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-value">
                        {stats.quiz.answered
                          ? `${Math.round(
                              (stats.quiz.correct / stats.quiz.answered) * 100,
                            )}%`
                          : '--'}
                      </div>
                      <div className="stat-label">答题正确率</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-value">{vocab.length}</div>
                      <div className="stat-label">生词总数</div>
                    </div>
                  </div>
                  <label className="field-label">
                    学习风格
                    <select
                      value={studyStyle}
                      onChange={(event) =>
                        setStudyStyle(event.target.value as StudyStyle)
                      }
                    >
                      <option value="relaxed">悠闲（轻松为主，不施压）</option>
                      <option value="standard">标准（适度计划）</option>
                      <option value="strict">严格（目标导向）</option>
                    </select>
                  </label>
                  <label className="field-label">
                    每日目标（分钟）
                    <input
                      type="number"
                      min="1"
                      value={dailyGoalMinutes}
                      onChange={(event) =>
                        setDailyGoalMinutes(Number(event.target.value))
                      }
                    />
                  </label>
                  <div className="advice-box">
                    {buildStudyAdvice(
                      studyStyle,
                      Math.round((stats.daily[todayKeyLocal()] ?? 0) / 60),
                      Math.round(stats.totalSeconds / 60),
                      dailyGoalMinutes,
                      stats.quiz.answered
                        ? Math.round(
                            (stats.quiz.correct / stats.quiz.answered) * 100,
                          )
                        : null,
                      vocab.filter((item) => item.status === 'learning').length,
                    )}
                  </div>
                </>
              ) : (
                <p className="lookup-loading">加载中…</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {defaultFolderPrompt ? (
        <div
          className="modal-overlay"
          onClick={() => setDefaultFolderPrompt(null)}
        >
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>设为默认路径</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setDefaultFolderPrompt(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <p>
                是否将「{defaultFolderPrompt.folder}」设为默认打开
                {defaultFolderPrompt.kind === 'video' ? '视频' : '字幕'}的目录？
              </p>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={defaultFolderPrompt.dontAskAgain}
                  onChange={(event) =>
                    setDefaultFolderPrompt({
                      ...defaultFolderPrompt,
                      dontAskAgain: event.target.checked,
                    })
                  }
                />
                以后不再提醒
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  onClick={() => setDefaultFolderPrompt(null)}
                >
                  取消
                </button>
                {defaultFolderPrompt.dontAskAgain ? (
                  <button type="button" onClick={confirmNoRemindOnly}>
                    仅确认不再提醒
                  </button>
                ) : null}
                <button
                  type="button"
                  className="primary-action"
                  onClick={confirmDefaultFolder}
                >
                  设为默认
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {testSetupOpen ? (
        <div className="modal-overlay" onClick={() => setTestSetupOpen(false)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>单词检测设置</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setTestSetupOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <label className="field-label">
                模式
                <select
                  value={testMode}
                  onChange={(event) =>
                    setTestMode(event.target.value as 'zh2en' | 'en2zh')
                  }
                >
                  <option value="zh2en">汉译英（看中文写英文）</option>
                  <option value="en2zh">英译汉（看英文写中文）</option>
                </select>
              </label>
              <div className="vocab-filter">
                <input
                  type="date"
                  max={todayKeyLocal()}
                  value={testDateStart}
                  onChange={(event) => setTestDateStart(event.target.value)}
                />
                <span>至</span>
                <input
                  type="date"
                  max={todayKeyLocal()}
                  value={testDateEnd}
                  onChange={(event) => setTestDateEnd(event.target.value)}
                />
                <span className="lookup-example">
                  共 {vocabInRange(testDateStart, testDateEnd).length} 个单词
                </span>
              </div>
              <label className="field-label">
                出题数量
                <input
                  type="number"
                  min="1"
                  value={testCount}
                  onChange={(event) => {
                    const max = vocabInRange(testDateStart, testDateEnd).length;
                    const value = Number(event.target.value);
                    setTestCount(
                      Number.isFinite(value)
                        ? Math.max(1, Math.min(value, Math.max(1, max)))
                        : 1,
                    );
                  }}
                />
              </label>
              <button
                type="button"
                className="primary-action"
                onClick={beginTest}
              >
                开始检测
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeTest ? (
        <div className="modal-overlay" onClick={() => undefined}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>
                {activeTest.mode === 'zh2en' ? '汉译英' : '英译汉'} ·{' '}
                {activeTest.index + 1} / {activeTest.words.length}
              </strong>
              <button
                type="button"
                className="lookup-close"
                onClick={pauseActiveTest}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="test-prompt">
                {activeTest.mode === 'zh2en'
                  ? (vocab.find(
                      (item) =>
                        item.word.toLowerCase() ===
                        activeTest.words[activeTest.index].toLowerCase(),
                    )?.chinese ?? '')
                  : activeTest.words[activeTest.index]}
              </div>
              <input
                className="test-input"
                value={activeTest.input}
                onChange={(event) =>
                  setActiveTest({ ...activeTest, input: event.target.value })
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    handleTestNext();
                  }
                }}
                placeholder="在这里输入答案"
                autoFocus
              />
              <div className="modal-actions">
                <button type="button" onClick={pauseActiveTest}>
                  暂停
                </button>
                <button type="button" onClick={() => finishTest(true)}>
                  结束测试
                </button>
                <button
                  type="button"
                  className="primary-action"
                  onClick={handleTestNext}
                >
                  {activeTest.index + 1 >= activeTest.words.length
                    ? '完成'
                    : '下一个'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {confirmState ? (
        <div
          className="modal-overlay confirm-overlay"
          onClick={() => {
            confirmState.resolve(false);
            setConfirmState(null);
          }}
        >
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>确认</strong>
            </div>
            <div className="modal-body">
              <p>{confirmState.message}</p>
              <div className="modal-actions">
                <button
                  type="button"
                  onClick={() => {
                    confirmState.resolve(false);
                    setConfirmState(null);
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className={
                    confirmState.danger === false
                      ? 'primary-action'
                      : 'danger-action'
                  }
                  onClick={() => {
                    confirmState.resolve(true);
                    setConfirmState(null);
                  }}
                >
                  {confirmState.confirmLabel ?? '删除'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="modal-overlay" onClick={() => setSettingsOpen(false)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>设置</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setSettingsOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <label className="field-label">
                服务商
                <select
                  value={aiSettings.provider}
                  onChange={(event) => handleProviderChange(event.target.value)}
                >
                  <option value="deepseek">DeepSeek（国内可用，推荐）</option>
                  <option value="openai">OpenAI</option>
                  <option value="custom">自定义（OpenAI 兼容）</option>
                </select>
              </label>
              <label className="field-label">
                API Key
                <input
                  type="password"
                  value={aiSettings.apiKey}
                  onChange={(event) =>
                    setAiSettings((current) => ({
                      ...current,
                      apiKey: event.target.value,
                    }))
                  }
                  placeholder="sk-..."
                />
              </label>
              {aiSettings.provider === 'custom' ? (
                <>
                  <label className="field-label">
                    接口地址 Base URL
                    <input
                      value={aiSettings.baseUrl}
                      onChange={(event) =>
                        setAiSettings((current) => ({
                          ...current,
                          baseUrl: event.target.value,
                        }))
                      }
                      placeholder="https://api.deepseek.com"
                    />
                  </label>
                  <label className="field-label">
                    模型名称
                    <input
                      value={aiSettings.model}
                      onChange={(event) =>
                        setAiSettings((current) => ({
                          ...current,
                          model: event.target.value,
                        }))
                      }
                      placeholder="deepseek-chat"
                    />
                  </label>
                </>
              ) : (
                <p className="hint">
                  接口地址：{aiSettings.baseUrl}　模型：{aiSettings.model}
                </p>
              )}
              <p className="hint">
                Key 只保存在本机，不会上传到除你所选 AI 服务商以外的任何地方。
              </p>
              <div className="settings-section">
                <div className="lookup-section-title">主题</div>
                <div className="theme-list">
                  {THEMES.map((item) => (
                    <button
                      type="button"
                      className={`theme-option${
                        theme === item.id ? ' active' : ''
                      }`}
                      key={item.id}
                      onClick={() => setTheme(item.id)}
                    >
                      <span
                        className="theme-swatch"
                        style={{ background: item.swatch }}
                      />
                      <span className="theme-name">{item.name}</span>
                      {theme === item.id ? (
                        <span className="theme-check">✓</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
              <div className="settings-section">
                <div className="lookup-section-title">掌握颜色</div>
                <div className="color-list">
                  {PASS_COLORS.map((color) => (
                    <button
                      type="button"
                      key={color.value}
                      className={`color-swatch${
                        settings?.passColor === color.value ? ' active' : ''
                      }`}
                      style={{ background: color.value }}
                      title={color.name}
                      onClick={async () => {
                        await window.api.setSettings({
                          passColor: color.value,
                        });
                        void loadSettings();
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="settings-section">
                <div className="lookup-section-title">存储位置</div>
                <div className="path-row">
                  <span>数据目录：{settings?.dataPath ?? '加载中…'}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const folder = await window.api.pickFolder();
                      if (!folder) {
                        return;
                      }
                      const confirmed = await askConfirm(
                        `确定要把数据存储位置改到「${folder}」吗？现有数据会复制到新目录，旧目录保留。`,
                        { confirmLabel: '确认修改', danger: false },
                      );
                      if (!confirmed) {
                        return;
                      }
                      try {
                        await window.api.setDataPath(folder);
                        await Promise.all([
                          loadSettings(),
                          loadLibrary(),
                          loadVocab(),
                          loadQuestionSets(),
                          loadStats(),
                          loadTestData(),
                          loadDue(),
                          loadDataSizes(),
                        ]);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : String(err),
                        );
                      }
                    }}
                  >
                    修改
                  </button>
                </div>
                <div className="path-row">
                  <span>视频默认目录：{settings?.videoFolder || '未设置'}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const folder = await window.api.pickFolder();
                      if (folder) {
                        await window.api.setSettings({ videoFolder: folder });
                        void loadSettings();
                      }
                    }}
                  >
                    修改
                  </button>
                </div>
                <div className="path-row">
                  <span>
                    字幕默认目录：{settings?.subtitleFolder || '未设置'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const folder = await window.api.pickFolder();
                      if (folder) {
                        await window.api.setSettings({
                          subtitleFolder: folder,
                        });
                        void loadSettings();
                      }
                    }}
                  >
                    修改
                  </button>
                </div>
                <div className="path-row">
                  <span>
                    字幕生成保存目录：{settings?.subtitleOutputFolder || '桌面'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const folder = await window.api.pickFolder();
                      if (folder) {
                        await window.api.setSettings({
                          subtitleOutputFolder: folder,
                        });
                        void loadSettings();
                      }
                    }}
                  >
                    修改
                  </button>
                </div>
              </div>
              <div className="settings-section">
                <div className="lookup-section-title">数据管理</div>
                <div className="data-list">
                  <div className="path-row">
                    <span>
                      视频库记录（{formatBytes(dataSizes?.library ?? 0)}）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (await askConfirm('确定要清空视频库记录吗？')) {
                          await window.api.clearData('library');
                          void loadLibrary();
                          void loadDataSizes();
                        }
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="path-row">
                    <span>
                      生词本（{formatBytes(dataSizes?.vocabulary ?? 0)}）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (await askConfirm('确定要清空生词本吗？')) {
                          await window.api.clearData('vocabulary');
                          void loadVocab();
                          void loadDataSizes();
                        }
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="path-row">
                    <span>
                      题目与考试记录（{formatBytes(dataSizes?.questions ?? 0)}）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (await askConfirm('确定要清空所有题目吗？')) {
                          await window.api.clearData('questions');
                          void loadQuestionSets();
                          void loadDataSizes();
                        }
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="path-row">
                    <span>
                      学习记录（{formatBytes(dataSizes?.stats ?? 0)}）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (await askConfirm('确定要清空学习记录吗？')) {
                          await window.api.clearData('stats');
                          void loadStats();
                          void loadDataSizes();
                        }
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="path-row">
                    <span>
                      检测报告（{formatBytes(dataSizes?.tests ?? 0)}）
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          await askConfirm(
                            '确定要清空所有检测报告和暂停的检测吗？',
                          )
                        ) {
                          await window.api.clearData('tests');
                          void loadTestData();
                          void loadDataSizes();
                        }
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="path-row">
                    <span>
                      缓存（{formatBytes(dataSizes?.cache ?? 0)}
                      ，关闭软件时自动清理）
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {exercise ? (
        <div className="modal-overlay" onClick={pauseExercise}>
          <div
            className="modal-card questions-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>
                {exercise.mode === 'exam' ? '题目考试' : '题目复习'}
              </strong>
              <button
                type="button"
                className="lookup-close"
                onClick={pauseExercise}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {exercise.set.difficultyHint ? (
                <div className="difficulty-hint">
                  {exercise.set.difficultyHint}
                </div>
              ) : null}
              {exercise.set.passage ? (
                <div className="reading-passage">
                  <div className="lookup-section-title">阅读理解短文</div>
                  <p>{exercise.set.passage}</p>
                </div>
              ) : null}
              {exercise.set.questions.map((question) => {
                const options =
                  exerciseOptions[question.id] ?? question.options;
                const chosen = exerciseAnswers[question.id];
                const correctText = question.options[question.answer];
                const correctIndex = options.indexOf(correctText);
                return (
                  <div className="question-card" key={question.id}>
                    <div className="question-head">
                      <span className="level-badge">{question.type}</span>{' '}
                      {question.question}
                    </div>
                    <div className="question-options">
                      {options.map((option, index) => {
                        let className = 'question-option';
                        if (chosen === option) {
                          className += ' chosen';
                        }
                        if (exerciseFinished && option === correctText) {
                          className += ' correct';
                        }
                        if (
                          exerciseFinished &&
                          chosen === option &&
                          option !== correctText
                        ) {
                          className += ' wrong';
                        }
                        return (
                          <button
                            type="button"
                            className={className}
                            key={index}
                            onClick={() =>
                              handleExerciseAnswer(question, option)
                            }
                          >
                            {String.fromCharCode(65 + index)}. {option}
                          </button>
                        );
                      })}
                    </div>
                    {exerciseFinished && chosen !== undefined ? (
                      <div className="question-answer">
                        <p>
                          <strong>
                            正确答案：
                            {String.fromCharCode(65 + correctIndex)}
                          </strong>
                        </p>
                        <p className="lookup-example">{question.explanation}</p>
                        <button
                          type="button"
                          onClick={() => {
                            if (video?.path !== exercise.set.videoPath) {
                              setError(
                                `这道题来自「${exercise.set.videoName}」，请先在视频库打开该视频后再跳转。`,
                              );
                              return;
                            }
                            const el = videoRef.current;
                            if (el) {
                              el.currentTime = question.startTime;
                              void el.play().catch(() => undefined);
                            }
                          }}
                        >
                          跳转到视频相关片段
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <div className="exercise-footer">
                <span>
                  用时 {Math.floor(exerciseSeconds / 60)}:
                  {String(exerciseSeconds % 60).padStart(2, '0')}
                </span>
                {!exerciseFinished ? (
                  <>
                    <button type="button" onClick={pauseExercise}>
                      退出练习
                    </button>
                    <button
                      type="button"
                      className="primary-action"
                      onClick={finishExercise}
                    >
                      {exercise.mode === 'exam' ? '考试完毕' : '复习完毕'}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={closeExercise}>
                    关闭
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {practiceListOpen ? (
        <div
          className="modal-overlay"
          onClick={() => {
            setExamEditMode(false);
            setPracticeListOpen(false);
          }}
        >
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>题目考试</strong>
              <div className="modal-header-actions">
                <button
                  type="button"
                  onClick={() => setExamEditMode((value) => !value)}
                >
                  {examEditMode ? '完成' : '编辑'}
                </button>
                <button
                  type="button"
                  className="lookup-close"
                  onClick={() => {
                    setExamEditMode(false);
                    setPracticeListOpen(false);
                  }}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="modal-body">
              {examEditMode ? (
                <div className="batch-toolbar">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedExamVideos(
                        selectedExamVideos.length ===
                          questionSets.filter(
                            (set, index, arr) =>
                              arr.findIndex(
                                (item) => item.videoPath === set.videoPath,
                              ) === index,
                          ).length
                          ? []
                          : [
                              ...new Set(
                                questionSets.map((set) => set.videoPath),
                              ),
                            ],
                      )
                    }
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    className="danger-action"
                    onClick={deleteSelectedExamVideos}
                    disabled={selectedExamVideos.length === 0}
                  >
                    删除所选
                  </button>
                </div>
              ) : null}
              {questionSets.length === 0 ? (
                <p className="lookup-loading">
                  还没有生成过题目，点顶部「出题」先生成一套。
                </p>
              ) : (
                <>
                  {questionSets.some((set) => set.favorite) ? (
                    <button
                      type="button"
                      className="album-item"
                      onClick={() => setFavoriteOpen(true)}
                    >
                      <div className="album-info">
                        <div className="review-name">⭐ 收藏试卷</div>
                        <div className="lookup-example">
                          {questionSets.filter((set) => set.favorite).length} 套
                        </div>
                      </div>
                      <span className="album-arrow">进入 ›</span>
                    </button>
                  ) : null}
                  {[
                    ...new Map(
                      questionSets.map((set) => [set.videoPath, set]),
                    ).values(),
                  ].map((set) => (
                    <div
                      className="album-item"
                      key={set.videoPath}
                      onClick={() => {
                        setExamAlbumPath(set.videoPath);
                        setPracticeListOpen(false);
                      }}
                    >
                      <div className="album-info">
                        <div className="review-name">{set.videoName}</div>
                        <div className="lookup-example">
                          {
                            questionSets.filter(
                              (item) => item.videoPath === set.videoPath,
                            ).length
                          }{' '}
                          套题 · 已考{' '}
                          {
                            questionSets.filter(
                              (item) =>
                                item.videoPath === set.videoPath &&
                                item.exam.count > 0,
                            ).length
                          }{' '}
                          套
                        </div>
                      </div>
                      {examEditMode ? (
                        <button
                          type="button"
                          className={`select-btn${
                            selectedExamVideos.includes(set.videoPath)
                              ? ' selected'
                              : ''
                          }`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedExamVideos((prev) =>
                              prev.includes(set.videoPath)
                                ? prev.filter((path) => path !== set.videoPath)
                                : [...prev, set.videoPath],
                            );
                          }}
                        >
                          {selectedExamVideos.includes(set.videoPath)
                            ? '✓'
                            : '○'}
                        </button>
                      ) : null}
                      <span className="album-arrow">进入 ›</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {examAlbumPath ? (
        <div className="modal-overlay" onClick={() => setExamAlbumPath(null)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>题目考试 · 专辑</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setExamAlbumPath(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {questionSets
                .filter((set) => set.videoPath === examAlbumPath)
                .map((set) => (
                  <div className="review-item" key={set.id}>
                    <div className="review-info">
                      <div className="review-name">{set.name}</div>
                      <div className="lookup-example">
                        {set.mode === 'reading' ? '阅读理解' : '练习题'} ·{' '}
                        {set.difficulty} ·{' '}
                        {set.exam.count > 0
                          ? `已考 · 正确率 ${set.exam.accuracy}% · 用时 ${Math.round(set.exam.totalTimeSeconds / 60)} 分钟`
                          : '未考'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="star-btn"
                      onClick={() => toggleFavorite(set.id)}
                      title={set.favorite ? '取消收藏' : '收藏'}
                    >
                      {set.favorite ? '★' : '☆'}
                    </button>
                    <button type="button" onClick={() => setPreviewSet(set)}>
                      预览
                    </button>
                    {set.exam.count > 0 ? (
                      <button
                        type="button"
                        onClick={() => setExamRecordSet(set)}
                      >
                        查看记录
                      </button>
                    ) : null}
                    <button type="button" onClick={() => renameSet(set)}>
                      重命名
                    </button>
                    {set.exam.count === 0 ? (
                      <button
                        type="button"
                        className="primary-action"
                        onClick={() => startExercise(set, 'exam')}
                      >
                        开始考试
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary-action"
                        onClick={() => startExercise(set, 'review')}
                      >
                        复习
                      </button>
                    )}
                    <button
                      type="button"
                      className="library-remove"
                      onClick={() => deleteSet(set.id)}
                      title="删除这套题"
                    >
                      ×
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : null}

      {examRecordSet ? (
        <div className="modal-overlay" onClick={() => setExamRecordSet(null)}>
          <div
            className="modal-card questions-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>考试记录 · {examRecordSet.name}</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setExamRecordSet(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="exercise-footer">
                <span>
                  正确率 {examRecordSet.exam.accuracy}% · 用时{' '}
                  {Math.round(examRecordSet.exam.totalTimeSeconds / 60)} 分钟
                </span>
              </div>
              {examRecordSet.passage ? (
                <div className="reading-passage">
                  <div className="lookup-section-title">阅读理解短文</div>
                  <p>{examRecordSet.passage}</p>
                </div>
              ) : null}
              {examRecordSet.questions.map((question) => {
                const chosen = examRecordSet.exam.answers[question.id];
                const correctText = question.options[question.answer];
                const per =
                  examRecordSet.review.perQuestion[String(question.id)];
                const reviewRate =
                  per && per.answered
                    ? Math.round((per.correct / per.answered) * 100)
                    : 0;
                return (
                  <div className="question-card" key={question.id}>
                    <div className="question-head">
                      <span className="level-badge">{question.type}</span>{' '}
                      {question.question}{' '}
                      {examRecordSet.review.count > 0 ? (
                        <span className="level-badge">
                          复习正确率 {reviewRate}%
                        </span>
                      ) : null}
                    </div>
                    <div className="question-options">
                      {question.options.map((option, index) => {
                        let className = 'question-option';
                        if (chosen === option) {
                          className += ' chosen';
                        }
                        if (option === correctText) {
                          className += ' correct';
                        }
                        if (chosen === option && option !== correctText) {
                          className += ' wrong';
                        }
                        const count = per?.optionCounts[option] ?? 0;
                        return (
                          <button
                            type="button"
                            className={className}
                            key={index}
                            disabled
                          >
                            {String.fromCharCode(65 + index)}. {option}
                            {examRecordSet.review.count > 0
                              ? `（选 ${count} 次）`
                              : ''}
                          </button>
                        );
                      })}
                    </div>
                    <div className="question-answer">
                      <p>
                        <strong>
                          正确答案：{String.fromCharCode(65 + question.answer)}
                        </strong>
                      </p>
                      <p className="lookup-example">{question.explanation}</p>
                    </div>
                  </div>
                );
              })}
              {examRecordSet.review.count > 0 ? (
                <div className="review-summary">
                  <div className="lookup-section-title">复习数据</div>
                  <div className="exercise-footer">
                    <span>
                      复习 {examRecordSet.review.count} 次 · 平均正确率{' '}
                      {examRecordSet.review.accuracy}% · 平均用时{' '}
                      {examRecordSet.review.count
                        ? (
                            examRecordSet.review.totalTimeSeconds /
                            examRecordSet.review.count /
                            60
                          ).toFixed(1)
                        : '0'}{' '}
                      分钟
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {reviewOpen ? (
        <div className="modal-overlay" onClick={() => setReviewOpen(false)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>题目复习</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setReviewOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {questionSets.filter((set) => set.exam.count > 0).length === 0 ? (
                <p className="lookup-loading">
                  还没有考过的题目，先去「题目考试」完成一次考试。
                </p>
              ) : (
                [
                  ...new Map(
                    questionSets
                      .filter((set) => set.exam.count > 0)
                      .map((set) => [set.videoPath, set]),
                  ).values(),
                ].map((set) => (
                  <div
                    className="album-item"
                    key={set.videoPath}
                    onClick={() => {
                      setReviewAlbumPath(set.videoPath);
                      setReviewOpen(false);
                    }}
                  >
                    <div className="album-info">
                      <div className="review-name">{set.videoName}</div>
                      <div className="lookup-example">
                        {
                          questionSets.filter(
                            (item) =>
                              item.videoPath === set.videoPath &&
                              item.exam.count > 0,
                          ).length
                        }{' '}
                        套题
                      </div>
                    </div>
                    <span className="album-arrow">进入 ›</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {reviewAlbumPath ? (
        <div className="modal-overlay" onClick={() => setReviewAlbumPath(null)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>题目复习 · 专辑</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setReviewAlbumPath(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {questionSets
                .filter(
                  (set) =>
                    set.videoPath === reviewAlbumPath && set.exam.count > 0,
                )
                .map((set) => (
                  <div className="review-set-block" key={set.id}>
                    <div className="review-name">{set.name}</div>
                    <div className="stats-grid">
                      <div className="stat-card">
                        <div className="stat-value">{set.review.accuracy}%</div>
                        <div className="stat-label">平均正确率</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-value">
                          {set.review.count
                            ? (
                                set.review.totalTimeSeconds /
                                set.review.count /
                                60
                              ).toFixed(1)
                            : '0'}
                        </div>
                        <div className="stat-label">平均用时(分钟)</div>
                      </div>
                    </div>
                    <div className="question-data">
                      {set.questions.map((question) => {
                        const per = set.review.perQuestion[String(question.id)];
                        const correctRate =
                          per && per.answered
                            ? Math.round((per.correct / per.answered) * 100)
                            : 0;
                        const counts = per
                          ? Object.entries(per.optionCounts)
                              .map(([text, count]) => `${text}:${count}`)
                              .join('  ')
                          : '';
                        return (
                          <div className="question-data-row" key={question.id}>
                            <span>
                              {question.id}. {question.question.slice(0, 22)}…
                            </span>
                            <span>正确率 {correctRate}%</span>
                            {counts ? <span>选项 {counts}</span> : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : null}

      {favoriteOpen ? (
        <div className="modal-overlay" onClick={() => setFavoriteOpen(false)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>⭐ 收藏试卷</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setFavoriteOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {questionSets.filter((set) => set.favorite).length === 0 ? (
                <p className="lookup-loading">还没有收藏的试卷。</p>
              ) : (
                questionSets
                  .filter((set) => set.favorite)
                  .map((set) => (
                    <div className="album-item" key={set.id}>
                      <div className="album-info">
                        <div className="review-name">
                          {set.videoName} · {set.name}
                        </div>
                        <div className="lookup-example">
                          {set.mode === 'reading' ? '阅读理解' : '练习题'} ·{' '}
                          {set.difficulty}
                        </div>
                      </div>
                      <button type="button" onClick={() => setPreviewSet(set)}>
                        预览
                      </button>
                      {set.exam.count === 0 ? (
                        <button
                          type="button"
                          className="primary-action"
                          onClick={() => startExercise(set, 'exam')}
                        >
                          开始考试
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary-action"
                          onClick={() => startExercise(set, 'review')}
                        >
                          复习
                        </button>
                      )}
                      <button
                        type="button"
                        className="star-btn"
                        onClick={() => toggleFavorite(set.id)}
                      >
                        ★
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {previewSet ? (
        <div className="modal-overlay" onClick={() => setPreviewSet(null)}>
          <div
            className="modal-card questions-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>预览 · {previewSet.name}</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setPreviewSet(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              {previewSet.passage ? (
                <div className="reading-passage">
                  <div className="lookup-section-title">阅读理解短文</div>
                  <p>{previewSet.passage}</p>
                </div>
              ) : null}
              {previewSet.questions.map((question) => (
                <div className="question-card" key={question.id}>
                  <div className="question-head">
                    <span className="level-badge">{question.type}</span>{' '}
                    {question.question}
                  </div>
                  <div className="question-options">
                    {question.options.map((option, index) => (
                      <button
                        type="button"
                        className="question-option"
                        key={index}
                        disabled
                      >
                        {String.fromCharCode(65 + index)}. {option}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {renameTarget ? (
        <div className="modal-overlay" onClick={() => setRenameTarget(null)}>
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>重命名</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setRenameTarget(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <label className="field-label">
                名称
                <input
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  autoFocus
                />
              </label>
              <button
                type="button"
                className="primary-action"
                onClick={confirmRename}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {questionSetupOpen ? (
        <div
          className="modal-overlay"
          onClick={() => setQuestionSetupOpen(false)}
        >
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>出题设置</strong>
              <button
                type="button"
                className="lookup-close"
                onClick={() => setQuestionSetupOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <label className="field-label">
                难度
                <select
                  value={questionDifficulty}
                  onChange={(event) =>
                    setQuestionDifficulty(event.target.value)
                  }
                >
                  <option>高中</option>
                  <option>四级</option>
                  <option>六级</option>
                  <option>考研英语一</option>
                  <option>考研英语二</option>
                  <option>雅思</option>
                  <option>托福</option>
                </select>
              </label>
              <label className="field-label">
                题型
                <select
                  value={questionMode}
                  onChange={(event) =>
                    setQuestionMode(event.target.value as 'quiz' | 'reading')
                  }
                >
                  <option value="quiz">常规练习题（主旨/细节/推断等）</option>
                  <option value="reading">阅读理解（归纳成短文再出题）</option>
                </select>
              </label>
              <button
                type="button"
                className="primary-action"
                onClick={startGenerateQuestions}
              >
                开始出题
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StandaloneTitlebar({ title }: { title: string }) {
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    void window.api.isMaximized().then(setMaximized);
    const unsubMax = window.api.onMaximizedChanged(setMaximized);
    const unsubFs = window.api.onFullscreenChanged(setFullscreen);
    return () => {
      unsubMax();
      unsubFs();
    };
  }, []);
  return (
    <div className="titlebar">
      <div className="titlebar-title">{title}</div>
      <div className="titlebar-controls">
        <button
          type="button"
          className="win-btn"
          title={fullscreen ? '退出全屏' : '全屏'}
          onClick={() => void window.api.toggleFullscreen().then(setFullscreen)}
        >
          {fullscreen ? '⤢' : '⛶'}
        </button>
        <button
          type="button"
          className="win-btn"
          title="最小化"
          onClick={() => void window.api.minimizeWindow()}
        >
          —
        </button>
        <button
          type="button"
          className="win-btn"
          title={maximized ? '还原' : '最大化'}
          onClick={() => void window.api.toggleMaximize().then(setMaximized)}
        >
          {maximized ? '❐' : '□'}
        </button>
        <button
          type="button"
          className="win-btn win-close"
          title="关闭"
          onClick={() => void window.api.closeWindow()}
        >
          ×
        </button>
      </div>
    </div>
  );
}

function readWordlistRange(): { start: string; end: string } {
  try {
    const raw = localStorage.getItem('engtutor-wordlist-range');
    if (!raw) {
      return { start: '', end: '' };
    }
    const parsed = JSON.parse(raw) as { start?: unknown; end?: unknown };
    return {
      start: typeof parsed.start === 'string' ? parsed.start : '',
      end: typeof parsed.end === 'string' ? parsed.end : '',
    };
  } catch {
    return { start: '', end: '' };
  }
}

export function StandaloneWordlist() {
  const [vocab, setVocab] = useState<VocabularyEntry[]>([]);
  const [scale, setScale] = useState(1);
  const [showWord, setShowWord] = useState(true);
  const [showPhonetic, setShowPhonetic] = useState(true);
  const [showMeaning, setShowMeaning] = useState(true);
  const [showLevel, setShowLevel] = useState(true);
  const initialRange = readWordlistRange();
  const [dateStart, setDateStart] = useState(initialRange.start);
  const [dateEnd, setDateEnd] = useState(initialRange.end);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  useEffect(() => {
    void window.api.listVocab().then(setVocab);
  }, []);
  useEffect(() => {
    localStorage.setItem(
      'engtutor-wordlist-range',
      JSON.stringify({ start: dateStart, end: dateEnd }),
    );
  }, [dateStart, dateEnd]);
  const filtered = vocab.filter((entry) => {
    const key = dateKeyFromTimestamp(entry.addedAt);
    return (!dateStart || key >= dateStart) && (!dateEnd || key <= dateEnd);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const playWordAudio = (word: string, type: 1 | 2) => {
    const audio = new Audio(
      `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${type}`,
    );
    void audio.play().catch(() => undefined);
  };
  return (
    <div className="app">
      <StandaloneTitlebar title="单词表" />
      <div className="wordlist-options toolbar">
        <label>
          <input
            type="checkbox"
            checked={showWord}
            onChange={(event) => setShowWord(event.target.checked)}
          />
          单词
        </label>
        <label>
          <input
            type="checkbox"
            checked={showPhonetic}
            onChange={(event) => setShowPhonetic(event.target.checked)}
          />
          音标
        </label>
        <label>
          <input
            type="checkbox"
            checked={showMeaning}
            onChange={(event) => setShowMeaning(event.target.checked)}
          />
          翻译
        </label>
        <label>
          <input
            type="checkbox"
            checked={showLevel}
            onChange={(event) => setShowLevel(event.target.checked)}
          />
          等级
        </label>
        <div className="vocab-filter">
          <input
            type="date"
            max={todayKeyLocal()}
            value={dateStart}
            onChange={(event) => {
              setDateStart(event.target.value);
              setPage(1);
            }}
          />
          <span>至</span>
          <input
            type="date"
            max={todayKeyLocal()}
            value={dateEnd}
            onChange={(event) => {
              setDateEnd(event.target.value);
              setPage(1);
            }}
          />
          <button
            type="button"
            onClick={() => {
              setDateStart('');
              setDateEnd('');
              setPage(1);
            }}
          >
            全部
          </button>
        </div>
      </div>
      <div
        className="modal-body wordlist-body"
        onWheel={(event) => {
          if (event.ctrlKey) {
            event.preventDefault();
            setScale((s) =>
              Math.min(2, Math.max(0.7, s + (event.deltaY < 0 ? 0.1 : -0.1))),
            );
          }
        }}
      >
        <div className="wordlist-table-wrap" style={{ zoom: scale }}>
          <table className="wordlist-table">
            <thead>
              <tr>
                {showWord ? <th>单词</th> : null}
                {showPhonetic ? <th>音标</th> : null}
                {showMeaning ? <th>释义</th> : null}
                {showLevel ? <th>等级</th> : null}
              </tr>
            </thead>
            <tbody>
              {pageItems.map((entry) => (
                <tr key={entry.word}>
                  {showWord ? <td>{entry.word}</td> : null}
                  {showPhonetic ? (
                    <td>
                      {entry.ukPhonetic ? (
                        <span className="phonetic-group">
                          英/{entry.ukPhonetic}/
                          <button
                            type="button"
                            className="audio-btn"
                            onClick={() => playWordAudio(entry.word, 1)}
                          >
                            🔊
                          </button>
                        </span>
                      ) : null}
                      {entry.usPhonetic ? (
                        <span className="phonetic-group">
                          美/{entry.usPhonetic}/
                          <button
                            type="button"
                            className="audio-btn"
                            onClick={() => playWordAudio(entry.word, 2)}
                          >
                            🔊
                          </button>
                        </span>
                      ) : null}
                      {!entry.ukPhonetic &&
                      !entry.usPhonetic &&
                      entry.phonetic ? (
                        <>
                          <span className="phonetic-group">
                            英/{entry.phonetic}/
                            <button
                              type="button"
                              className="audio-btn"
                              onClick={() => playWordAudio(entry.word, 1)}
                            >
                              🔊
                            </button>
                          </span>
                          <span className="phonetic-group">
                            美/{entry.phonetic}/
                            <button
                              type="button"
                              className="audio-btn"
                              onClick={() => playWordAudio(entry.word, 2)}
                            >
                              🔊
                            </button>
                          </span>
                        </>
                      ) : null}
                    </td>
                  ) : null}
                  {showMeaning ? <td>{entry.chinese ?? ''}</td> : null}
                  {showLevel ? (
                    <td>{entry.levels.join(' / ') || '—'}</td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="wordlist-pager">
          <span>共 {filtered.length} 个单词</span>
          <div className="wordlist-pager-controls">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(1)}
            >
              首页
            </button>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </button>
            <span>
              第 {page} / {totalPages} 页
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage(totalPages)}
            >
              末页
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StandaloneReport() {
  const [records, setRecords] = useState<TestRecord[]>([]);
  const [selected, setSelected] = useState<TestRecord | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [scale, setScale] = useState(1);
  const [selfChecks, setSelfChecks] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void window.api
      .listTests()
      .then((list) => setRecords(list as TestRecord[]));
  }, []);
  const openRecord = (record: TestRecord) => {
    setSelected(record);
    setSelfChecks(record.selfChecks ?? {});
  };
  const updateSelfCheck = async (index: number, value: boolean) => {
    if (!selected) {
      return;
    }
    const next = { ...selfChecks, [String(index)]: value };
    setSelfChecks(next);
    try {
      const list = (await window.api.updateTestSelfChecks(
        selected.id,
        next,
      )) as TestRecord[];
      setRecords(list);
      const updated = list.find((item) => item.id === selected.id) ?? null;
      if (updated) {
        setSelected(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const deleteSelected = async () => {
    try {
      const list = (await window.api.deleteTests(selectedIds)) as TestRecord[];
      setRecords(list);
      setSelectedIds([]);
      setEditMode(false);
      setConfirmDelete(false);
    } catch (err) {
      setConfirmDelete(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const checkedCount = Object.values(selfChecks).filter(
    (value) => typeof value === 'boolean',
  ).length;
  return (
    <div className="app">
      <StandaloneTitlebar title="检测报告" />
      {error ? <div className="error">{error}</div> : null}
      {!selected ? (
        <div className="batch-toolbar toolbar">
          <button
            type="button"
            onClick={() => {
              setEditMode((value) => !value);
              setSelectedIds([]);
            }}
          >
            {editMode ? '完成' : '编辑'}
          </button>
          {editMode ? (
            <button
              type="button"
              className="danger-action"
              disabled={selectedIds.length === 0}
              onClick={() => setConfirmDelete(true)}
            >
              删除所选
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        className="modal-body"
        style={{ zoom: scale }}
        onWheel={(event) => {
          if (event.ctrlKey) {
            event.preventDefault();
            setScale((s) =>
              Math.min(2, Math.max(0.7, s + (event.deltaY < 0 ? 0.1 : -0.1))),
            );
          }
        }}
      >
        <div className="lookup-example" style={{ marginBottom: '0.5rem' }}>
          Ctrl + 滚轮缩放
        </div>
        {selected ? (
          <div>
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setSelfChecks({});
              }}
            >
              返回列表
            </button>
            <div className="test-summary">
              {selected.mode === 'zh2en' ? '汉译英' : '英译汉'} ·{' '}
              {selected.dateStart || '全部'} ~ {selected.dateEnd || '全部'} ·
              完成 {selected.completedCount}/{selected.plannedCount} ·{' '}
              {selected.mode === 'zh2en'
                ? `正确率 ${selected.accuracy}%`
                : checkedCount
                  ? `自查正确率 ${selected.accuracy}%（已自查 ${checkedCount}/${selected.items.length}）`
                  : '正确率 待自查'}
            </div>
            <table className="test-report-table">
              <thead>
                <tr>
                  <th>题目</th>
                  <th>你的答案</th>
                  <th>正确答案</th>
                  <th>结果</th>
                </tr>
              </thead>
              <tbody>
                {selected.items.map((item, index) => (
                  <tr key={index}>
                    <td>{item.prompt}</td>
                    <td>
                      {selected.mode === 'zh2en'
                        ? renderZhDiff(item.userAnswer, item.correctAnswer)
                        : item.userAnswer || '—'}
                    </td>
                    <td>{item.correctAnswer}</td>
                    <td className="result-cell">
                      {selected.mode === 'zh2en' ? (
                        item.isCorrect ? (
                          '√'
                        ) : (
                          '×'
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`self-circle${
                              selfChecks[String(index)] === true ? ' ok' : ''
                            }`}
                            onClick={() => void updateSelfCheck(index, true)}
                          >
                            √
                          </button>
                          <button
                            type="button"
                            className={`self-circle${
                              selfChecks[String(index)] === false ? ' bad' : ''
                            }`}
                            onClick={() => void updateSelfCheck(index, false)}
                          >
                            ×
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          records.map((record) => (
            <div className="review-item" key={record.id}>
              {editMode ? (
                <button
                  type="button"
                  className={`select-btn${
                    selectedIds.includes(record.id) ? ' selected' : ''
                  }`}
                  onClick={() =>
                    setSelectedIds((prev) =>
                      prev.includes(record.id)
                        ? prev.filter((id) => id !== record.id)
                        : [...prev, record.id],
                    )
                  }
                >
                  {selectedIds.includes(record.id) ? '✓' : '○'}
                </button>
              ) : null}
              <div className="review-info">
                <div className="review-name">
                  {new Date(record.createdAt).toLocaleString()} ·{' '}
                  {record.mode === 'zh2en' ? '汉译英' : '英译汉'}
                </div>
                <div className="lookup-example">
                  {record.mode === 'zh2en'
                    ? `正确率 ${record.accuracy}%`
                    : record.selfChecks &&
                        Object.keys(record.selfChecks).length > 0
                      ? `自查正确率 ${record.accuracy}%`
                      : '正确率 待自查'}{' '}
                  · {record.completedCount}/{record.plannedCount}
                </div>
              </div>
              {!editMode ? (
                <button type="button" onClick={() => openRecord(record)}>
                  查看
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>
      {confirmDelete ? (
        <div
          className="modal-overlay confirm-overlay"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <strong>确认</strong>
            </div>
            <div className="modal-body">
              <p>
                确定要删除所选的 {selectedIds.length}{' '}
                份检测报告吗？删除后不可恢复。
              </p>
              <div className="modal-actions">
                <button type="button" onClick={() => setConfirmDelete(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="danger-action"
                  onClick={() => void deleteSelected()}
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
