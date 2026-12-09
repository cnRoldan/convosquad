type PassCounts = { attempts: number | null; recordedAsMade: number | null };
type HistoricPassCounts = PassCounts & { callUps: number; matches: number };

function rate(counts: PassCounts): number | null {
  const { attempts, recordedAsMade } = counts;
  if (attempts === null || recordedAsMade === null || !Number.isSafeInteger(attempts)
    || !Number.isSafeInteger(recordedAsMade) || attempts <= 0
    || recordedAsMade < 0 || recordedAsMade > attempts) return null;
  return recordedAsMade / attempts;
}

export function chroniclePassingComparison(current: PassCounts | undefined, previous: HistoricPassCounts | undefined) {
  if (!current || !previous || previous.callUps < 3 || previous.matches < previous.callUps) return null;
  const currentRate = rate(current);
  const previousRate = rate(previous);
  if (currentRate === null || previousRate === null) return null;
  return { currentRate, previousRate, sessions: previous.callUps, matches: previous.matches };
}
