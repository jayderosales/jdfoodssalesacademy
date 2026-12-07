/**
 * Next free account code for a new cash/bank/e-wallet account. The seeded cash accounts are 1010–1060 and
 * receivables start at 1100, so new ones go in 1070, 1080, 1090, then 1061–1099, then 10901–10999
 * (five digits still sort before 1100). Null when all are taken. Pure.
 */
export function nextCashCode(existing: Iterable<string>): string | null {
  const used = new Set(existing);
  const candidates: string[] = ["1070", "1080", "1090"];
  for (let n = 1061; n <= 1099; n++) candidates.push(String(n));
  for (let n = 10901; n <= 10999; n++) candidates.push(String(n));
  return candidates.find((c) => !used.has(c)) ?? null;
}
