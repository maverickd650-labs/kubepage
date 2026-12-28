const separators = /[\\/_+.#"@[({&]/;
const spaces = /[\s-]/;

/**
 * How well the words match a name: 1 when they are the same, 0 when they don't match. Every letter has to be in the
 * name, in order. The score falls a little for a letter that starts a later word, and a lot for one that is further
 * on inside a word. This gives the order that cmdk had.
 */
export function matchName(name: string, words: string): number {
  const letters = fold(name);
  const wanted = fold(words);
  const known = new Map<string, number>();

  // The best score for the wanted letters after the first `done`, when the name is used up to `from`.
  const scoreFrom = (from: number, done: number): number => {
    if (done === wanted.length) return from === letters.length ? 1 : 0.99;
    const key = `${from},${done}`;
    const before = known.get(key);
    if (before !== undefined) return before;

    let best = 0;
    let at = letters.indexOf(wanted.charAt(done), from);
    while (at >= 0) {
      let score = scoreFrom(at + 1, done + 1) * jump(name, from, at);
      if (name.charAt(at) !== words.charAt(done)) score *= 0.9999;
      best = Math.max(best, score);
      at = letters.indexOf(wanted.charAt(done), at + 1);
    }
    known.set(key, best);
    return best;
  };
  return scoreFrom(0, 0);
}

const fold = (text: string) => text.toLowerCase().replace(/[\s-]/g, " ");

/** What is left of the score after skipping the letters between two places in the name. */
function jump(name: string, from: number, to: number): number {
  if (to === from) return 1;
  // Skipping the start of the name costs nothing extra, however long that is.
  const distance = (skipped: number) => (from > 0 ? 0.999 ** skipped : 1);
  const count = (kind: RegExp) =>
    [...name.slice(from, to - 1)].filter((letter) => kind.test(letter)).length;

  const previous = name.charAt(to - 1);
  if (separators.test(previous)) return 0.8 * distance(count(separators));
  if (spaces.test(previous)) return 0.9 * distance(count(spaces));
  return 0.17 * distance(to - from);
}
