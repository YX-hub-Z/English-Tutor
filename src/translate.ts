import { loadPipelineWithFallback } from './hf';

type ProgressCallback = (done: number, total: number) => void;

let translatorPromise: Promise<any> | null = null;

function getTranslator(): Promise<any> {
  if (!translatorPromise) {
    translatorPromise = (async () => {
      return loadPipelineWithFallback('translation', 'Xenova/opus-mt-en-zh');
    })().catch((error) => {
      translatorPromise = null;
      throw error;
    });
  }
  return translatorPromise;
}

export async function translateTexts(
  texts: string[],
  onProgress: ProgressCallback,
): Promise<string[]> {
  const translator = await getTranslator();
  const results: string[] = [];
  for (let i = 0; i < texts.length; i += 1) {
    const text = texts[i].trim();
    if (!text) {
      results.push('');
      continue;
    }
    const output = await translator(text);
    results.push(output?.[0]?.translation_text ?? '');
    onProgress(i + 1, texts.length);
  }
  return results;
}
