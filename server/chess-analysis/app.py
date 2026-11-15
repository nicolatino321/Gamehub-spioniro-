"""Bounded, private analysis jobs for Dev/Support accounts. GPL-3.0-or-later."""
import hmac
import json
import os
import queue
import secrets
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from analysis import PROFILES, parse_game, review

AUTH_URL = os.getenv("AUTH_URL", "http://supabase-rest:3000/rpc/account_login")
TTL = 1800
jobs = {}
lock = threading.RLock()
pending = queue.Queue(maxsize=3)


class ApiError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def authorize(data):
    username, code = data.get("username"), data.get("code")
    if not isinstance(username, str) or not isinstance(code, str) or not 1 <= len(username) <= 32 or not 1 <= len(code) <= 64:
        raise ApiError(401, "Bitte zuerst anmelden.")
    request = urllib.request.Request(AUTH_URL, data=json.dumps({"p_username": username, "p_code": code}).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            account = json.load(response)
    except urllib.error.HTTPError:
        raise ApiError(401, "Die Anmeldung konnte nicht bestätigt werden.") from None
    except (OSError, ValueError):
        raise ApiError(503, "Die Kontoprüfung ist gerade nicht erreichbar.") from None
    if isinstance(account, list):
        account = account[0] if account else {}
    if not isinstance(account, dict) or account.get("role") not in ("dev", "support"):
        raise ApiError(403, "Diese Testversion ist nur für Dev- und Support-Konten freigeschaltet.")
    return str(account.get("user_id") or account.get("id")), username.lower().strip()


def public_job(job, result=True):
    out = {key: job[key] for key in ("id", "status", "done", "total", "created", "error")}
    if result and job["status"] == "done":
        out["report"] = job["report"]
    return out


def purge_jobs():
    with lock:
        for key in list(jobs):
            if time.time() - jobs[key]["created"] > TTL:
                jobs[key]["cancelled"].set()
                jobs.pop(key)


def expire_jobs():
    while True:
        time.sleep(30)
        purge_jobs()


def new_job(data):
    owner, username = authorize(data)
    profile = data.get("profile", "quick")
    if not isinstance(profile, str) or profile not in PROFILES:
        raise ApiError(400, "Unbekannte Analysestufe.")
    try:
        _, moves = parse_game(data.get("pgn"))
    except ValueError as e:
        raise ApiError(400, str(e)) from None
    purge_jobs()
    with lock:
        if any(j["owner"] == owner and j["status"] in ("queued", "running") for j in jobs.values()):
            raise ApiError(409, "Für dein Konto läuft bereits eine Analyse. Bitte zuerst abschließen oder abbrechen.")
        if len(jobs) >= 24 or pending.full():
            raise ApiError(429, "Der Analyseserver ist gerade ausgelastet. Bitte gleich erneut versuchen.")
        job = {"id": secrets.token_hex(16), "token": secrets.token_urlsafe(32), "owner": owner,
               "username": username, "status": "queued", "done": 0, "total": len(moves),
               "created": time.time(), "error": None, "cancelled": threading.Event(),
               "pgn": data["pgn"], "profile": profile}
        jobs[job["id"]] = job
        pending.put_nowait(job)
        return {**public_job(job), "token": job["token"], "expiresIn": TTL}


def find_job(job_id, data):
    with lock:
        job = jobs.get(job_id)
        supplied = data.get("token")
        if not job or time.time() - job["created"] > TTL or not isinstance(supplied, str) or not supplied.isascii() or not hmac.compare_digest(job["token"], supplied):
            raise ApiError(404, "Diese Analyse ist nicht verfügbar oder abgelaufen. Bitte neu starten.")
        return job


def work():
    while True:
        job = pending.get()
        try:
            with lock:
                if job["cancelled"].is_set():
                    job["status"] = "cancelled"
                    continue
                job["status"] = "running"

            def progress(done, total, _row):
                with lock:
                    job["done"], job["total"] = done, total

            report = review(job["pgn"], job["profile"], progress, job["cancelled"].is_set)
            with lock:
                if job["cancelled"].is_set():
                    job["status"] = "cancelled"
                else:
                    job["report"], job["status"] = report, "done"
        except InterruptedError:
            with lock:
                job["status"] = "cancelled"
        except (ValueError, TimeoutError) as e:
            with lock:
                job["status"], job["error"] = "error", str(e)
        except Exception:
            # No PGN, credentials or process details enter logs or API errors.
            with lock:
                job["status"], job["error"] = "error", "Die Engine konnte diese Partie nicht analysieren. Bitte erneut versuchen."
        finally:
            job.pop("pgn", None)
            pending.task_done()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def send_json(self, status, body):
        encoded = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"ok": True, "engine": "Stockfish 19", "review": "Spioniro Review 1", "devOnly": True})
        else:
            self.send_json(404, {"error": "Nicht gefunden."})

    def do_POST(self):
        try:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                raise ApiError(400, "Ungültige Anfrage.") from None
            if not 1 <= length <= 65536:
                raise ApiError(413, "Die Anfrage ist zu groß oder leer.")
            self.connection.settimeout(10)
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ApiError(400, "Ungültige Anfrage.")
            if self.path == "/jobs":
                self.send_json(202, new_job(data))
                return
            if self.path == "/session":
                owner, _ = authorize(data)
                with lock:
                    own = [j for j in jobs.values() if j["owner"] == owner and time.time() - j["created"] <= TTL]
                    job = max(own, key=lambda j: j["created"]) if own else None
                    self.send_json(200, {**public_job(job), "token": job["token"]} if job else None)
                return
            parts = self.path.strip("/").split("/")
            if len(parts) == 3 and parts[0] == "jobs" and parts[2] in ("read", "cancel"):
                job = find_job(parts[1], data)
                with lock:
                    if parts[2] == "cancel" and job["status"] in ("queued", "running"):
                        job["cancelled"].set()
                        job["status"] = "cancelled"
                    self.send_json(200, public_job(job))
                return
            raise ApiError(404, "Nicht gefunden.")
        except ApiError as e:
            self.send_json(e.status, {"error": e.message})
        except (ValueError, UnicodeError):
            self.send_json(400, {"error": "Die Anfrage enthält keine gültigen Daten."})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            pass


if __name__ == "__main__":
    threading.Thread(target=work, daemon=True).start()
    threading.Thread(target=expire_jobs, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", 8092), Handler)
    server.daemon_threads = True
    server.serve_forever()
