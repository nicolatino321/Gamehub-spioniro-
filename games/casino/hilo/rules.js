(function (root) {
  'use strict';

  const MIN_RANK = 1;
  const MAX_RANK = 13;
  const HOUSE_EDGE = 0.96;

  function isRank(value) {
    return Number.isInteger(value) && value >= MIN_RANK && value <= MAX_RANK;
  }

  function isCorrectGuess(previousRank, nextRank, direction) {
    if (!isRank(previousRank) || !isRank(nextRank)) return false;
    if (direction === 'higher') return nextRank > previousRank;
    if (direction === 'lower') return nextRank < previousRank;
    return false;
  }

  function probability(rank, direction) {
    if (!isRank(rank)) return 0;
    if (direction === 'higher') return (MAX_RANK - rank) / MAX_RANK;
    if (direction === 'lower') return (rank - MIN_RANK) / MAX_RANK;
    return 0;
  }

  function multiplier(rank, direction) {
    const chance = probability(rank, direction);
    return chance > 0 ? HOUSE_EDGE / chance : 0;
  }

  root.HiLoRules = { MIN_RANK, MAX_RANK, HOUSE_EDGE, isRank, isCorrectGuess, probability, multiplier };
})(typeof window === 'undefined' ? globalThis : window);
