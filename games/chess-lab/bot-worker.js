// Web Worker für die Schach-Bots: rechnet den Zug im Hintergrund, damit die Oberfläche flüssig bleibt.
// Nachricht rein: { id, game:{ board, turn, castling, ep, halfmove, fullmove }, cfg }  ·  raus: { id, move } oder { id, error }
importScripts('./bot-engine.js');
self.onmessage = function (e) {
  var d = e.data || {};
  try {
    var pos = self.BotEngine.fromGame(d.game);
    self.postMessage({ id: d.id, move: self.BotEngine.chooseMove(pos, d.cfg || {}, Math.random) });
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err && err.message || err) });
  }
};
