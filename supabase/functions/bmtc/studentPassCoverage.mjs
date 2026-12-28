/**
 * Match a pass leg against the bus's ordered stop IDs. Extra bus stops do not
 * count as approved stops. Ambiguous matches are discarded on looping routes.
 */
export function findPassCoverage(legs, busStops, boardingIndex, destinationIndex) {
  if (!Array.isArray(legs) || legs.length < 1 || legs.length > 3
    || !Number.isInteger(boardingIndex) || !Number.isInteger(destinationIndex)
    || boardingIndex < 0 || destinationIndex >= busStops.length
    || destinationIndex <= boardingIndex) return null;

  const seen = new Set();
  for (const [index, leg] of legs.entries()) {
    if (!Array.isArray(leg) || leg.length < 2
      || (index > 0 && legs[index - 1].at(-1) !== leg[0])) return null;
    for (const stop of leg.slice(index ? 1 : 0)) {
      if (seen.has(stop)) return null;
      seen.add(stop);
    }
  }

  const matches = [];
  for (const leg of legs) {
    for (const orderedStops of [leg, [...leg].reverse()]) {
      const positions = orderedStops.map(stop => busStops.indexOf(stop));
      const followsLeg = positions.every((position, index) =>
        position >= 0 && position === busStops.lastIndexOf(orderedStops[index])
        && (index === 0 || position > positions[index - 1]));
      if (!followsLeg || !positions.includes(boardingIndex)) continue;

      const endIndex = positions.at(-1);
      if (boardingIndex >= endIndex) continue;
      if (destinationIndex <= endIndex && !positions.includes(destinationIndex)) continue;

      const chargeFromIndex = destinationIndex > endIndex ? endIndex : null;
      matches.push({ chargeFromIndex, coveredUntilIndex: chargeFromIndex ?? destinationIndex });
    }
  }

  if (!matches.length) return null;
  const first = matches[0];
  return matches.every(match => match.chargeFromIndex === first.chargeFromIndex) ? first : null;
}
