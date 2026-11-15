/* Wordle-Auswertung, ohne DOM (auch in Node testbar: scripts/test-wordle-words.mjs).
   Erst exakte Treffer (grün), dann übrige Buchstaben von links nach rechts (gelb),
   aber nur so oft, wie sie im Lösungswort nach Abzug der grünen Treffer noch vorkommen. */
(function (root) {
  'use strict';
  function scoreGuess(guess, answer) {
    const n = answer.length, out = Array(n).fill('absent'), remain = {};
    for (let i = 0; i < n; i++) {
      if (guess[i] === answer[i]) out[i] = 'correct';
      else remain[answer[i]] = (remain[answer[i]] || 0) + 1;
    }
    for (let i = 0; i < n; i++) {
      if (out[i] !== 'correct' && remain[guess[i]]) { out[i] = 'present'; remain[guess[i]]--; }
    }
    return out;
  }
  root.WordleScore = { scoreGuess };
})(typeof window !== 'undefined' ? window : globalThis);
