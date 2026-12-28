export interface DictionaryEntry {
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

const cache = new Map<string, DictionaryEntry | null>();

function stripTags(input: string): string {
  return input.replace(/<[^>]+>/g, '').trim();
}

function parsePosTranslation(text: string): {
  partOfSpeech: string;
  chinese: string;
} {
  const match = text.match(/^([a-zA-Z]+\.?)\s*(.*)$/);
  if (match) {
    return {
      partOfSpeech: match[1].replace(/\.$/, ''),
      chinese: match[2].trim(),
    };
  }
  return { partOfSpeech: '', chinese: text.trim() };
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const value = key(item);
    if (!seen.has(value)) {
      seen.add(value);
      result.push(item);
    }
  }
  return result;
}

async function fetchYoudao(word: string): Promise<Partial<DictionaryEntry>> {
  const dicts = JSON.stringify({
    count: 99,
    dicts: [['ec'], ['rel_word'], ['blng_sents_part']],
  });
  const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(
    word,
  )}&dicts=${encodeURIComponent(dicts)}`;
  const response = await fetch(url);
  if (!response.ok) {
    return {};
  }
  const data = await response.json();
  const ecWord = data?.ec?.word?.[0];
  const examTypes: unknown[] = Array.isArray(data?.ec?.exam_type)
    ? (data.ec.exam_type as unknown[])
    : [];
  const levels: string[] = Array.from(
    new Set(examTypes.map((item) => String(item))),
  );
  const rawTranslations: { partOfSpeech: string; chinese: string }[] = [];
  for (const tr of ecWord?.trs ?? []) {
    for (const t of tr?.tr ?? []) {
      for (const item of t?.l?.i ?? []) {
        if (typeof item === 'string') {
          rawTranslations.push(parsePosTranslation(item));
        }
      }
    }
  }
  const translations = uniqueBy(
    rawTranslations,
    (item) => `${item.partOfSpeech}|${item.chinese}`,
  );

  const rawDerivatives: {
    partOfSpeech: string;
    word: string;
    chinese: string;
  }[] = [];
  for (const rel of data?.rel_word?.rels ?? []) {
    const pos = rel?.rel?.pos ?? '';
    for (const w of rel?.rel?.words ?? []) {
      rawDerivatives.push({
        partOfSpeech: String(pos),
        word: String(w?.word ?? ''),
        chinese: stripTags(String(w?.tran ?? '')),
      });
    }
  }
  const derivatives = uniqueBy(
    rawDerivatives,
    (item) => `${item.partOfSpeech}|${item.word}|${item.chinese}`,
  );

  const phraseMap = new Map<string, Set<string>>();
  for (const webItem of data?.web_trans?.['web-translation'] ?? []) {
    const phrase = String(webItem?.key ?? '').trim();
    if (!phrase || phrase.toLowerCase() === word.toLowerCase()) {
      continue;
    }
    for (const tr of webItem?.trans ?? []) {
      const value = stripTags(String(tr?.value ?? ''));
      if (value) {
        const set = phraseMap.get(phrase) ?? new Set<string>();
        set.add(value);
        phraseMap.set(phrase, set);
      }
    }
  }
  const phrases = Array.from(phraseMap.entries()).map(([phrase, values]) => ({
    phrase,
    chinese: Array.from(values).join('；'),
  }));

  const rawExamples: { english: string; chinese: string }[] = (
    data?.blng_sents_part?.['sentence-pair'] ?? []
  )
    .map((item: any) => ({
      english: stripTags(String(item?.['sentence-eng'] ?? '')),
      chinese: stripTags(String(item?.['sentence-translation'] ?? '')),
    }))
    .filter((item: any) => item.english && item.chinese);
  const examples = uniqueBy(rawExamples, (item) => item.english);

  return {
    usPhonetic: ecWord?.usphone ? String(ecWord.usphone) : undefined,
    ukPhonetic: ecWord?.ukphone ? String(ecWord.ukphone) : undefined,
    chinese: translations[0]?.chinese ?? phrases[0]?.chinese,
    levels,
    translations,
    phrases,
    derivatives,
    examples,
  };
}

async function fetchEnglish(word: string): Promise<{
  phonetic?: string;
  audioUrl?: string;
  definitions: { partOfSpeech: string; definition: string; example?: string }[];
}> {
  try {
    const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(
      word,
    )}`;
    const response = await fetch(url);
    if (!response.ok) {
      return { definitions: [] };
    }
    const data = await response.json();
    const entry = data?.[0];
    const phonetics = entry?.phonetics ?? [];
    return {
      phonetic: entry?.phonetic ?? phonetics.find((p: any) => p?.text)?.text,
      audioUrl: phonetics.find((p: any) => p?.audio)?.audio,
      definitions: (entry?.meanings ?? [])
        .slice(0, 4)
        .flatMap((meaning: any) =>
          (meaning?.definitions ?? []).slice(0, 2).map((definition: any) => ({
            partOfSpeech: meaning?.partOfSpeech ?? '',
            definition: definition?.definition ?? '',
            example: definition?.example,
          })),
        )
        .filter((item: any) => item.definition),
    };
  } catch {
    return { definitions: [] };
  }
}

export async function lookupWord(
  word: string,
): Promise<DictionaryEntry | null> {
  const key = word.toLowerCase();
  if (cache.has(key)) {
    return cache.get(key) ?? null;
  }
  const [youdao, english] = await Promise.all([
    fetchYoudao(word),
    fetchEnglish(word),
  ]);
  const hasContent =
    (youdao.levels ?? []).length > 0 ||
    (youdao.translations ?? []).length > 0 ||
    english.definitions.length > 0;
  if (!hasContent) {
    cache.set(key, null);
    return null;
  }
  const entry: DictionaryEntry = {
    word,
    phonetic: english.phonetic ?? youdao.usPhonetic,
    usPhonetic: youdao.usPhonetic,
    ukPhonetic: youdao.ukPhonetic,
    audioUrl: english.audioUrl,
    usAudio: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=2`,
    ukAudio: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=1`,
    chinese: youdao.chinese,
    levels: youdao.levels ?? [],
    translations: youdao.translations ?? [],
    definitions: english.definitions,
    phrases: youdao.phrases ?? [],
    derivatives: youdao.derivatives ?? [],
    examples: youdao.examples ?? [],
  };
  cache.set(key, entry);
  return entry;
}
