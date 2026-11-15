import unittest
import threading
import time
from unittest.mock import patch
import chess
import chess.engine

from analysis import classify, eval_json, expectation, parse_game, review, is_sacrifice
import app

FOOLS_MATE = '[White "Test Weiß"]\n[Black "Test Schwarz"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'


class ClassificationTests(unittest.TestCase):
    def test_loss_boundaries(self):
        for loss, expected in [(0, "excellent"), (.019, "excellent"), (.02, "good"),
                (.049, "good"), (.05, "inaccuracy"), (.099, "inaccuracy"),
                (.10, "mistake"), (.199, "mistake"), (.20, "blunder"), (1, "blunder")]:
            self.assertEqual(classify(loss=loss, is_best=False), expected)
        self.assertEqual(classify(loss=0, is_best=True), "best")
        self.assertEqual(classify(loss=0, is_best=True, forced=True, book=True), "best")

    def test_special_labels_need_evidence(self):
        self.assertEqual(classify(loss=0, is_best=True, best_points=.7, sacrifice=False), "best")
        self.assertEqual(classify(loss=.004, is_best=True, best_points=.7, played_points=.696, sacrifice=True), "brilliant")
        self.assertNotEqual(classify(loss=.1, is_best=False, best_points=.7, played_points=.6, sacrifice=True), "brilliant")
        self.assertNotEqual(classify(loss=0, is_best=True, best_points=.99, played_points=.99, sacrifice=True), "brilliant")
        self.assertEqual(classify(loss=0, is_best=True, best_points=.5, second_points=.2), "great")
        self.assertEqual(classify(loss=.2, is_best=False, best_points=.75, played_points=.55, opponent_loss=.15), "miss")
        self.assertEqual(classify(loss=.2, is_best=False, book=True), "blunder")

    def test_black_perspective_and_mate(self):
        score = chess.engine.PovScore(chess.engine.Cp(-300), chess.WHITE)
        self.assertGreater(expectation({"score": score}, chess.BLACK, 30), .5)
        self.assertLess(expectation({"score": score}, chess.WHITE, 30), .5)
        self.assertEqual(eval_json(chess.engine.PovScore(chess.engine.Mate(-3), chess.WHITE))["mate"], -3)

    def test_strict_input(self):
        for pgn in ("", "garbage", "x" * 32769, "1. e4 e5 2. Ke3 *",
                    '[Variant "Atomic"]\n1.e4 *', '1.e4 *\n\n[Event "Second"]\n1.d4 *',
                    '[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n1.e4 *'):
            with self.assertRaises(ValueError):
                parse_game(pgn)
        self.assertEqual(len(parse_game(FOOLS_MATE)[1]), 4)
        self.assertTrue(parse_game('1.e4 a5 2.e5 d5 3.exd6 *')[1][-1].uci() == 'e5d6')
        self.assertTrue(parse_game('1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.d3 Bc5 5.O-O *')[1][-1].uci() == 'e1g1')

    def test_auth_is_server_side(self):
        with self.assertRaises(app.ApiError):
            app.authorize({"role": "dev"})
        with patch.object(app.urllib.request, "urlopen") as request:
            request.return_value.__enter__.return_value.read.return_value = b'{"role":"user","user_id":"x"}'
            with self.assertRaises(app.ApiError) as error:
                app.authorize({"username": "test", "code": "TEST", "role": "dev"})
            self.assertEqual(error.exception.status, 403)

    def test_expired_private_reports_are_removed(self):
        event = threading.Event()
        with patch.dict(app.jobs, {"expired": {"created": time.time()-app.TTL-1, "cancelled": event}}, clear=True):
            app.purge_jobs()
            self.assertEqual(app.jobs, {})
            self.assertTrue(event.is_set())


class EngineTests(unittest.TestCase):
    def test_real_game_and_terminal_positions(self):
        progress = []
        report = review(FOOLS_MATE, progress=lambda done, total, row: progress.append(done))
        self.assertIn("Stockfish", report["engine"])
        self.assertEqual(progress, [1, 2, 3, 4])
        self.assertEqual(len(report["rows"]), 4)
        self.assertIn(report["rows"][2]["kind"], ("blunder", "mistake"))
        self.assertEqual(report["rows"][-1]["evaluation"]["winner"], "b")
        self.assertEqual(report["rows"][-1]["evaluation"]["mate"], 0)
        self.assertGreater(report["summary"]["b"]["accuracy"], report["summary"]["w"]["accuracy"])
        for row in report["rows"]:
            board = chess.Board(row["beforeFen"])
            self.assertIn(chess.Move.from_uci(row["best"]["uci"]), board.legal_moves)
            board.push_uci(row["uci"])
            self.assertEqual(board.fen(), row["fen"])
        draw = review('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/3n4/2B1K3 w - - 0 1"]\n1.Bxd2 1/2-1/2')
        self.assertEqual(draw["rows"][-1]["evaluation"], {"cp": 0, "mate": None, "winner": None})
        promotion = review('[SetUp "1"]\n[FEN "7k/P7/6K1/8/8/8/8/8 w - - 0 1"]\n1.a8=Q# 1-0')
        self.assertEqual(promotion["rows"][0]["uci"], "a7a8q")
        self.assertIsNone(promotion["summary"]["b"]["accuracy"], "no fictitious accuracy for a side that never moved")

    def test_cancel(self):
        with self.assertRaises(InterruptedError):
            review(FOOLS_MATE, cancelled=lambda: True)


if __name__ == "__main__":
    unittest.main()
