import { type Request, requestWithin } from "./widgets/request";

const timeout = 3_000;
const maxWords = 200;
const maxSuggestions = 8;

/** Asks the search engine to finish the words. Gives none if that fails: the search itself still works. */
export async function suggest(
  url: string | undefined,
  words: string,
  request: () => Request = () => requestWithin(timeout),
): Promise<string[]> {
  if (!url || !words.trim()) return [];
  try {
    // [words, [suggestion, …], …]
    const answer = await request()(url + encodeURIComponent(words.slice(0, maxWords)));
    const suggestions: unknown[] = answer[1];
    return suggestions.filter((text) => typeof text === "string").slice(0, maxSuggestions);
  } catch {
    return [];
  }
}
