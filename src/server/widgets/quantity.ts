const suffixes: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  "": 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
};

/** Reads a Kubernetes quantity, such as 250m, 16Gi or 1e3. A missing one counts as 0. */
export function quantity(value = "0"): number {
  const [, amount, suffix = ""] =
    /^([+-]?[\d.]+(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(value) ?? [];
  const result = Number(amount) * (suffixes[suffix] ?? Number.NaN);
  if (Number.isNaN(result)) throw new Error(`not a quantity: ${value}`);
  return result;
}
