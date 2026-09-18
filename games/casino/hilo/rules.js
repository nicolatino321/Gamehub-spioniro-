(function (root) {
  'use strict';

  const MIN_RANK = 1;
  const MAX_RANK = 13;
  const HOUSE_EDGE = 0.96;

  function isRank(value) {
    return Number.isInteger(value) && value >= MIN_RANK && value <= MAX_RANK;
  }

  // Das Ass wird wie bei der üblichen HiLo-Regel als höchste Karte gewertet.
  function strength(value) {
    return value === MIN_RANK ? MAX_RANK + 1 : value;
  }

  function isCorrectGuess(previousRank, nextRank, direction) {
    if (!isRank(previousRank) || !isRank(nextRank)) return false;
    if (direction === 'higher') return strength(nextRank) > strength(previousRank);
    if (direction === 'lower') return strength(nextRank) < strength(previousRank);
    return false;
  }

  function probability(rank, direction) {
    if (!isRank(rank)) return 0;
    let matches = 0;
    for (let candidate = MIN_RANK; candidate <= MAX_RANK; candidate += 1) {
      if (isCorrectGuess(rank, candidate, direction)) matches += 1;
    }
    if (direction === 'higher' || direction === 'lower') return matches / MAX_RANK;
    return 0;
  }

  function multiplier(rank, direction) {
    const chance = probability(rank, direction);
    return chance > 0 ? HOUSE_EDGE / chance : 0;
  }

  root.HiLoRules = { MIN_RANK, MAX_RANK, HOUSE_EDGE, isRank, strength, isCorrectGuess, probability, multiplier };
})(typeof window === 'undefined' ? globalThis : window);
