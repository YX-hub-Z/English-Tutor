/// <reference types="@electron-forge/plugin-vite/forge-vite-env" />
declare module '*.css';

interface Window {
  api: {
    openVideo: () => Promise<{
      path: string;
      name: string;
      url: string;
      folder: string;
    } | null>;
    openSubtitle: () => Promise<{
      path: string;
      name: string;
      content: string;
      folder: string;
    } | null>;
    generateSubtitles: (videoPath: string) => Promise<{
      name: string;
      cues: { id: number; start: number; end: number; text: string }[];
      srtPath: string;
    } | null>;
    lookupWord: (word: string) => Promise<{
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
      definitions: {
        partOfSpeech: string;
        definition: string;
        example?: string;
      }[];
      phrases: { phrase: string; chinese: string }[];
      derivatives: { partOfSpeech: string; word: string; chinese: string }[];
      examples: { english: string; chinese: string }[];
    } | null>;
    listVideos: () => Promise<
      { path: string; name: string; lastOpenedAt: number }[]
    >;
    openVideoByPath: (videoPath: string) => Promise<{
      path: string;
      name: string;
      url: string;
      lastPosition: number;
      subtitle: {
        path: string;
        name: string;
        content: string;
      } | null;
    } | null>;
    removeVideo: (
      videoPath: string,
    ) => Promise<{ path: string; name: string; lastOpenedAt: number }[]>;
    getVideoThumbnail: (videoPath: string) => Promise<string | null>;
    updateVideoProgress: (
      videoPath: string,
      position: number,
    ) => Promise<unknown>;
    attachSubtitle: (
      videoPath: string,
      subtitlePath: string,
      subtitleName: string,
    ) => Promise<unknown>;
    toggleFullscreen: () => Promise<boolean>;
    minimizeWindow: () => Promise<boolean>;
    toggleMaximize: () => Promise<boolean>;
    closeWindow: () => Promise<boolean>;
    openStandalone: (view: 'wordlist' | 'report') => Promise<boolean>;
    isMaximized: () => Promise<boolean>;
    onFullscreenChanged: (
      callback: (fullscreen: boolean) => void,
    ) => () => void;
    onMaximizedChanged: (callback: (maximized: boolean) => void) => () => void;
    generateQuestions: (request: {
      apiKey: string;
      baseUrl: string;
      model: string;
      difficulty: string;
      mode: 'quiz' | 'reading';
      avoid?: string[];
      lines: { start: number; text: string }[];
    }) => Promise<{
      passage?: string;
      difficultyHint?: string;
      questions: {
        id: number;
        type: string;
        question: string;
        options: string[];
        answer: number;
        explanation: string;
        startTime: number;
        endTime: number;
      }[];
    }>;
    saveQuestionSet: (entry: {
      videoPath: string;
      videoName: string;
      mode: 'quiz' | 'reading';
      difficulty: string;
      difficultyHint?: string;
      passage?: string;
      questions: {
        id: number;
        type: string;
        question: string;
        options: string[];
        answer: number;
        explanation: string;
        startTime: number;
        endTime: number;
      }[];
    }) => Promise<unknown>;
    listQuestionSets: () => Promise<
      {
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
        questions: {
          id: number;
          type: string;
          question: string;
          options: string[];
          answer: number;
          explanation: string;
          startTime: number;
          endTime: number;
        }[];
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
      }[]
    >;
    deleteQuestionSet: (id: string) => Promise<unknown>;
    deleteVideoQuestionSetsBulk: (videoPaths: string[]) => Promise<unknown>;
    toggleQuestionSetFavorite: (id: string) => Promise<unknown>;
    renameQuestionSet: (id: string, name: string) => Promise<unknown>;
    recordExam: (
      id: string,
      durationSeconds: number,
      answers: Record<string, string>,
    ) => Promise<unknown>;
    recordReview: (
      id: string,
      durationSeconds: number,
      answers: Record<string, string>,
    ) => Promise<unknown>;
    listVocab: () => Promise<
      {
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
      }[]
    >;
    addVocab: (entry: {
      word: string;
      phonetic?: string;
      usPhonetic?: string;
      ukPhonetic?: string;
      chinese?: string;
      levels: string[];
    }) => Promise<
      {
        word: string;
        phonetic?: string;
        chinese?: string;
        levels: string[];
        status: 'learning' | 'mastered';
        addedAt: number;
        lastReviewAt?: number;
        reviewCount: number;
        lookupCount: number;
      }[]
    >;
    updateVocabStatus: (
      word: string,
      status: 'learning' | 'mastered',
    ) => Promise<unknown>;
    reviewVocab: (word: string, remembered: boolean) => Promise<unknown>;
    removeVocab: (word: string) => Promise<unknown>;
    getDueReview: () => Promise<number>;
    recordWordLookup: (word: string) => Promise<unknown>;
    getStudyStats: () => Promise<{
      totalSeconds: number;
      daily: Record<string, number>;
      quiz: { answered: number; correct: number };
    }>;
    addStudyTime: (seconds: number) => Promise<unknown>;
    recordQuizAnswer: (correct: boolean) => Promise<unknown>;
    getSettings: () => Promise<{
      videoFolder: string;
      subtitleFolder: string;
      subtitleOutputFolder: string;
      askDefaultFolder: boolean;
      passColor: string;
      dataPath: string;
    }>;
    setSettings: (patch: {
      videoFolder?: string;
      subtitleFolder?: string;
      subtitleOutputFolder?: string;
      askDefaultFolder?: boolean;
      passColor?: string;
    }) => Promise<unknown>;
    pickFolder: () => Promise<string | null>;
    getDataSizes: () => Promise<{
      library: number;
      vocabulary: number;
      questions: number;
      stats: number;
      tests: number;
      cache: number;
    }>;
    clearData: (
      kind: 'library' | 'vocabulary' | 'questions' | 'stats' | 'tests',
    ) => Promise<{ ok: boolean }>;
    setDataPath: (targetDir: string) => Promise<{ dataPath: string }>;
    listTests: () => Promise<
      {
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
        wrongWords: {
          word: string;
          userAnswer: string;
          correctAnswer: string;
        }[];
        items: {
          word: string;
          prompt: string;
          userAnswer: string;
          correctAnswer: string;
          isCorrect: boolean | null;
        }[];
        selfChecks?: Record<string, boolean>;
      }[]
    >;
    saveTest: (record: {
      mode: 'zh2en' | 'en2zh';
      dateStart: string;
      dateEnd: string;
      plannedCount: number;
      completedCount: number;
      correctCount: number;
      accuracy: number;
      status: 'completed' | 'unfinished';
      wrongWords: {
        word: string;
        userAnswer: string;
        correctAnswer: string;
      }[];
      items: {
        word: string;
        prompt: string;
        userAnswer: string;
        correctAnswer: string;
        isCorrect: boolean | null;
      }[];
      selfChecks?: Record<string, boolean>;
    }) => Promise<unknown>;
    updateTestSelfChecks: (
      id: string,
      checks: Record<string, boolean>,
    ) => Promise<unknown>;
    deleteTests: (ids: string[]) => Promise<unknown>;
    getPausedTest: () => Promise<{
      mode: 'zh2en' | 'en2zh';
      dateStart: string;
      dateEnd: string;
      plannedCount: number;
      words: string[];
      currentIndex: number;
      answers: { word: string; userAnswer: string }[];
      input?: string;
      startedAt: number;
    } | null>;
    savePausedTest: (test: {
      mode: 'zh2en' | 'en2zh';
      dateStart: string;
      dateEnd: string;
      plannedCount: number;
      words: string[];
      currentIndex: number;
      answers: { word: string; userAnswer: string }[];
      input?: string;
      startedAt: number;
    }) => Promise<unknown>;
    clearPausedTest: () => Promise<unknown>;
    translateCues: (texts: string[]) => Promise<string[]>;
    onAsrProgress: (callback: (message: string) => void) => () => void;
    onTranslateProgress: (
      callback: (progress: { done: number; total: number }) => void,
    ) => () => void;
  };
}
