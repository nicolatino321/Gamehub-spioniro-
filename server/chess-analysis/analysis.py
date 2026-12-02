"""Server-side standard-chess review. GPL-3.0-or-later; see NOTICE.md."""
import io
import math
import os
import time
from collections import Counter

import chess
import chess.engine
import chess.pgn

PROFILES = {"quick": (0.10, 60000, 16), "standard": (0.30, 180000, 20)}
LABELS = {
    "brilliant": "Brillant", "great": "Großartig", "best": "Bester Zug",
    "excellent": "Ausgezeichnet", "good": "Gut", "book": "Buchzug",
    "inaccuracy": "Ungenauigkeit", "mistake": "Fehler", "blunder": "Patzer",
    "miss": "Verpasste Chance",
}
# A small, explicitly maintained opening repertoire, not an external database.
OPENINGS = {
    "Spanische Partie": "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7",
    "Italienische Partie": "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3",
    "Zweispringerspiel": "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5",
    "Schottische Partie": "e4 e5 Nf3 Nc6 d4 exd4 Nxd4",
    "Russische Verteidigung": "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4",
    "Sizilianische Verteidigung": "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3",
    "Französische Verteidigung": "e4 e6 d4 d5 Nc3 Nf6",
    "Caro-Kann-Verteidigung": "e4 c6 d4 d5 Nc3 dxe4 Nxe4",
    "Damengambit": "d4 d5 c4 e6 Nc3 Nf6 Nf3 Be7",
    "Slawische Verteidigung": "d4 d5 c4 c6 Nf3 Nf6 Nc3",
    "Indische Verteidigung": "d4 Nf6 c4 e6 Nc3 Bb4",
    "Königsindische Verteidigung": "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6",
    "Englische Eröffnung": "c4 e5 Nc3 Nf6 Nf3 Nc6",
    "Réti-Eröffnung": "Nf3 d5 c4",
}
PIECE_VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}


class QuietBuilder(chess.pgn.GameBuilder):
    def handle_error(self, error):
        self.game.errors.append(error)


def parse_game(pgn):
    if not isinstance(pgn, str) or not pgn.strip() or len(pgn.encode("utf-8")) > 32768:
        raise ValueError("Bitte eine PGN-Partie mit höchstens 32 KB einfügen.")
    stream = io.StringIO(pgn.lstrip("\ufeff"))
    game = chess.pgn.read_game(stream, Visitor=QuietBuilder)
    if game is None or game.errors:
        raise ValueError("Die PGN enthält einen ungültigen Zug. Bitte die vollständige Partie prüfen.")
    if game.headers.get("Variant", "Standard").lower() not in ("standard", "chess", "normal"):
        raise ValueError("Die Testversion unterstützt normales Schach.")
    board = game.board()
    if not board.is_valid():
        raise ValueError("Die Ausgangsstellung ist keine gültige Schachstellung.")
    moves = list(game.mainline_moves())
    if not 1 <= len(moves) <= 300:
        raise ValueError("Bitte eine Partie mit 1 bis 300 Halbzügen laden.")
    if chess.pgn.read_game(stream, Visitor=QuietBuilder) is not None:
        raise ValueError("Bitte nur eine Partie auf einmal einfügen.")
    check = board.copy()
    for move in moves:
        if check.is_game_over() or move not in check.legal_moves:
            raise ValueError("Die PGN enthält einen Zug nach Partieende oder einen illegalen Zug.")
        check.push(move)
    return game, moves


def expectation(info, color, ply=None):
    # Modell „Spioniro Review 2“ (wie games/chess/local-analysis.js): Gewinnchance aus Centipawns mit der
    # Lichess-Kurve. Stockfishs WDL ist für Engine-gegen-Engine kalibriert (+1 Bauer ≈ 50 % Sieg) und
    # stufte normale Schwankungen in menschlichen Partien als Patzer ein.
    score = info["score"].pov(color)
    if score.is_mate():
        return 1.0 if score > chess.engine.Cp(0) else 0.0
    cp = max(-1000, min(1000, score.score()))
    return 1 / (1 + math.exp(-0.00368208 * cp))


def eval_json(score, after=None, mover=None):
    white = score.white()
    cp, mate = white.score(), white.mate()
    if mate and mover is not None and ((mate > 0) == (mover == chess.WHITE)):
        mate = (1 if mate > 0 else -1) * max(0, abs(mate) - 1)
    result = {"cp": cp, "mate": mate, "winner": None}
    outcome = after.outcome() if after else None
    if outcome:
        result = {"cp": 0 if outcome.winner is None else None,
                  "mate": None if outcome.winner is None else 0,
                  "winner": None if outcome.winner is None else ("w" if outcome.winner else "b")}
    return result


def material(board, color):
    return sum(PIECE_VALUE[p.piece_type] * (1 if p.color == color else -1) for p in board.piece_map().values())


def is_sacrifice(board, move, pv):
    """Conservative: the engine's line actually accepts a net minor-piece sacrifice."""
    if len(pv) < 2 or pv[0] != move:
        return False
    color = board.turn
    before = material(board, color)
    copy = board.copy()
    copy.push(move)
    reply = pv[1]
    if reply not in copy.legal_moves or not copy.is_capture(reply):
        return False
    victim = copy.piece_at(reply.to_square)
    if not victim or victim.color != color or PIECE_VALUE[victim.piece_type] < 3:
        return False
    copy.push(reply)
    if len(pv) > 2 and pv[2] in copy.legal_moves:
        copy.push(pv[2])
    return before - material(copy, color) >= 2


def classify(*, loss, is_best, forced=False, book=False, sacrifice=False, best_points=0.5,
             played_points=0.5, second_points=None, opponent_loss=0):
    if forced:
        return "best"
    if book and loss < 0.02:
        return "book"
    if loss <= 0.005 and sacrifice and played_points >= 0.4 and best_points < 0.95:
        return "brilliant"
    if is_best and second_points is not None and best_points >= 0.4 and best_points - second_points >= 0.15:
        return "great"
    if opponent_loss >= 0.10 and best_points >= 0.65 and played_points < 0.60 and loss >= 0.10:
        return "miss"
    if is_best:
        return "best"
    if loss < 0.02:
        return "excellent"
    if loss < 0.05:
        return "good"
    if loss < 0.10:
        return "inaccuracy"
    if loss < 0.20:
        return "mistake"
    return "blunder"


def line_json(board, moves, limit=8):
    copy = board.copy()
    line = []
    for move in moves[:limit]:
        if move not in copy.legal_moves:
            break
        san = copy.san(move)
        copy.push(move)
        line.append({"uci": move.uci(), "san": san, "fen": copy.fen()})
    return line


def explain(kind, forced, opening, best_san, played_san, after, player_mate):
    if after.is_checkmate():
        return "Du setzt den gegnerischen König schachmatt."
    if forced:
        return "Du hattest hier nur einen legalen Zug."
    if kind == "book":
        return "Bekannter Eröffnungszug: " + opening + "."
    if player_mate is not None and player_mate < 0:
        return "Nach diesem Zug kann dein Gegner Matt erzwingen. Besser war " + best_san + "."
    texts = {
        "brilliant": "Ein starkes Materialopfer: In der Enginevariante gibst du Material ab und behältst genügend Gegenwert.",
        "great": "Ein wichtiger Fund: Die zweitbeste untersuchte Möglichkeit ist deutlich schwächer.",
        "best": "Du hast den besten Zug der Serveranalyse gefunden.",
        "excellent": "Sehr nah am besten Zug. Die Alternative " + best_san + " ist etwas genauer.",
        "good": "Ein guter Zug mit einem kleinen Zugeständnis. Genauer war " + best_san + ".",
        "inaccuracy": "Du gibst deinem Gegner zusätzliche Chancen. Besser war " + best_san + ".",
        "mistake": "Dieser Zug verschlechtert deine Stellung deutlich. Besser war " + best_san + ".",
        "blunder": "Ein schwerer Fehler: Du gibst einen großen Teil deiner Chancen ab. Besser war " + best_san + ".",
        "miss": "Du nutzt den vorherigen Fehler deines Gegners nicht aus. Die Chance war " + best_san + ".",
    }
    return texts[kind]


def review(pgn, profile="quick", progress=lambda *_: None, cancelled=lambda: False):
    game, moves = parse_game(pgn)
    if profile not in PROFILES:
        raise ValueError("Unbekannte Analysestufe.")
    seconds, nodes, depth = PROFILES[profile]
    board = game.board()
    initial_fen = board.fen()
    rows, sans = [], []
    started = time.monotonic()
    executable = os.getenv("STOCKFISH_PATH", "/opt/stockfish/stockfish")
    with chess.engine.SimpleEngine.popen_uci(executable, timeout=15) as engine:
        options = {"Threads": 1, "Hash": 64}
        if "UCI_ShowWDL" in engine.options:
            options["UCI_ShowWDL"] = True
        engine.configure(options)
        engine_name = engine.id.get("name", "Stockfish")
        for index, move in enumerate(moves):
            if cancelled():
                raise InterruptedError("Analyse abgebrochen.")
            if time.monotonic() - started > 240:
                raise TimeoutError("Die Analyse hat zu lange gedauert. Bitte die Schnellanalyse verwenden.")
            color, before_fen = board.turn, board.fen()
            legal_count = board.legal_moves.count()
            limits = chess.engine.Limit(time=seconds, nodes=nodes, depth=depth)
            top = engine.analyse(board, limits, multipv=min(2, legal_count), game=game)
            best = top[0]
            best_move = best["pv"][0]
            played = next((info for info in top if info.get("pv", [None])[0] == move), None)
            if played is None:
                played = engine.analyse(board, limits, root_moves=[move], game=game)
            best_points = expectation(best, color, board.ply())
            played_points = expectation(played, color, board.ply())
            # Completed positions override a finite-depth estimate.
            after = board.copy()
            after.push(move)
            outcome = after.outcome()
            if outcome:
                played_points = 0.5 if outcome.winner is None else float(outcome.winner == color)
            loss = max(0.0, best_points - played_points)
            san, best_san = board.san(move), board.san(best_move)
            sans.append(san)
            opening = next((name for name, line in OPENINGS.items() if board.root().fen() == chess.STARTING_FEN and line.split()[:len(sans)] == sans), "")
            kind = classify(loss=loss, is_best=move == best_move or after.is_checkmate(), forced=legal_count == 1,
                book=bool(opening), sacrifice=is_sacrifice(board, move, played.get("pv", [])),
                best_points=best_points, played_points=played_points,
                second_points=expectation(top[1], color, board.ply()) if len(top) > 1 else None,
                opponent_loss=rows[-1]["loss"] if rows else 0)
            row = {"ply": index + 1, "moveNumber": board.fullmove_number,
                "color": "w" if color else "b", "san": san, "uci": move.uci(),
                "beforeFen": before_fen, "fen": after.fen(), "kind": kind, "label": LABELS[kind],
                "best": {"san": best_san, "uci": best_move.uci(), "line": line_json(board, best.get("pv", []))},
                "evaluation": eval_json(played["score"], after, color),
                "beforeEvaluation": eval_json(best["score"]),
                "loss": round(loss, 5), "depth": played.get("depth", 0), "forced": legal_count == 1,
                "explanation": explain(kind, legal_count == 1, opening, best_san, san, after, played["score"].pov(color).mate())}
            rows.append(row)
            board.push(move)
            progress(index + 1, len(moves), row)
        summary = {}
        for color in ("w", "b"):
            own = [r for r in rows if r["color"] == color]
            graded = [r for r in own if not r["forced"]]
            summary[color] = {"name": game.headers.get("White" if color == "w" else "Black", "Weiß" if color == "w" else "Schwarz"),
                "accuracy": round(sum(100 * math.exp(-4 * r["loss"]) for r in graded) / len(graded), 1) if graded else None,
                "counts": dict(Counter(r["kind"] for r in own))}
        return {"schema": 1, "engine": engine_name, "model": "Spioniro Review 2 (Gewinnchance)",
            "profile": profile, "initialFen": initial_fen, "result": game.headers.get("Result", "*"),
            "rows": rows, "summary": summary, "seconds": round(time.monotonic() - started, 1)}
