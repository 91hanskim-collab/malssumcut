"""Loopback-only server for the editor and local Whisper jobs."""
import json
import hmac
import ipaddress
import mimetypes
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections import defaultdict, deque
from http.cookies import SimpleCookie
import hosted_auth
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8000"))
DEV_URL = os.environ.get("MALSSUMCUT_DEV_URL", "").rstrip("/")
HOSTED_URL = (os.environ.get("MALSSUMCUT_PUBLIC_URL") or os.environ.get("RENDER_EXTERNAL_URL", "")).rstrip("/")
if DEV_URL and HOSTED_URL:
    raise ValueError("Choose hosted or local development mode")
if DEV_URL:
    parsed = urlsplit(DEV_URL)
    networks = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
    address = ipaddress.ip_address(parsed.hostname or "")
    if parsed.scheme != "http" or parsed.port != PORT or parsed.path or not any(address in n for n in networks):
        raise ValueError("Development URL must use a private IPv4 address and the server port")
PUBLIC_URL = DEV_URL or HOSTED_URL
PUBLIC_HOST = urlsplit(PUBLIC_URL).netloc if PUBLIC_URL else ""
if HOSTED_URL and (urlsplit(HOSTED_URL).scheme != "https" or not PUBLIC_HOST or urlsplit(HOSTED_URL).path):
    raise ValueError("MALSSUMCUT_PUBLIC_URL must be an HTTPS origin")
ATTEMPTS = defaultdict(deque)
AUTH_LOCK = threading.Lock()
MAX_BYTES = 2 * 1024**3
ASSETS = {"/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css",
          "/app.js": "app.js", "/local-analysis.js": "local-analysis.js", "/config.js": "config.js",
          "/sermon-segment-mockup.png": "sermon-segment-mockup.png", "/README.md": "README.md", "/hosted-ui.js": "hosted-ui.js", "/privacy.html": "privacy.html", "/privacy-contact.js": "privacy-contact.js"}
JOBS = {}
LOCK = threading.Lock()
BUSY = False

def run_job(job_id, folder):
    global BUSY
    try:
        output = Path(folder) / "result.json"
        process = subprocess.run([sys.executable, str(ROOT / "whisper_worker.py"),
                                  str(Path(folder) / "source"), str(output)],
                                 capture_output=True, text=True, timeout=6 * 3600)
        if process.returncode != 0 or not output.exists():
            print("Whisper worker failed:", process.stderr[-2500:], flush=True)
            raise RuntimeError("analysis failed")
        result = json.loads(output.read_text(encoding="utf-8"))
        with LOCK:
            JOBS[job_id].update(state="done", result=result)
    except Exception as exc:
        print("Local analysis error:", exc, flush=True)
        with LOCK:
            JOBS[job_id].update(state="error", error="음성 분석에 실패했어요. 영상의 오디오와 로컬 모델 설치 상태를 확인해 주세요.")
    finally:
        shutil.rmtree(folder, ignore_errors=True)
        with LOCK:
            BUSY = False

class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def valid_host(self):
        return self.headers.get("Host") == PUBLIC_HOST if PUBLIC_URL else self.headers.get("Host") in (f"localhost:{PORT}", f"127.0.0.1:{PORT}")

    def token(self):
        authorization = self.headers.get("Authorization", "")
        if authorization.startswith("Bearer "):
            return authorization[7:]
        try:
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
            name = "malssumcut-dev" if DEV_URL else "__Host-malssumcut"
            return cookies[name].value if name in cookies else ""
        except Exception:
            return ""

    def identity(self):
        return hosted_auth.user_id(self.token()) if HOSTED_URL else 0

    def redirect(self, target):
        self.send_response(303)
        self.send_header("Location", target)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def account_reply(self, status, data, token=None, clear=False):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if token or clear:
            name = "malssumcut-dev" if DEV_URL else "__Host-malssumcut"
            secure = "" if DEV_URL else "; Secure"
            self.send_header("Set-Cookie", name + "=" + (token or "") + "; Path=/" + secure + "; HttpOnly; SameSite=Lax; Max-Age=" + ("1209600" if token else "0"))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def auth_post(self, path):
        mobile = self.headers.get("X-Malssumcut-Client") == "mobile"
        if not mobile and self.headers.get("Origin") != PUBLIC_URL:
            return self.reply(403, {"error": "요청 주소를 확인해 주세요."})
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.reply(400, {"error": "JSON 요청이 필요해요."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                raise ValueError()
            data = json.loads(self.rfile.read(size))
            email, password = str(data.get("email", "")), str(data.get("password", ""))
        except (ValueError, TypeError, AttributeError):
            return self.reply(400, {"error": "입력 내용을 확인해 주세요."})
        if path in ("/api/auth/login", "/api/auth/register", "/api/auth/delete"):
            key = self.client_address[0]
            with AUTH_LOCK:
                now = time.time()
                q = ATTEMPTS[key]
                while q and q[0] < now - 300:
                    q.popleft()
                if len(q) >= 20:
                    return self.reply(429, {"error": "잠시 후 다시 시도해 주세요."})
                q.append(now)
        if path == "/api/auth/register" and os.environ.get("BETA_INVITE_CODE"):
            provided = str(data.get("invite", "")).encode()
            if not hmac.compare_digest(provided, os.environ["BETA_INVITE_CODE"].encode()):
                return self.reply(403, {"error": "베타 초대 코드를 확인해 주세요."})
        if path in ("/api/auth/login", "/api/auth/register"):
            token = hosted_auth.authenticate(email, password, path.endswith("register"))
            if not token:
                return self.reply(401, {"error": "이메일과 비밀번호를 확인해 주세요. 비밀번호는 12자 이상이에요."})
            return self.account_reply(200, {"token": token} if mobile else {"ok": True}, None if mobile else token)
        uid = self.identity()
        if uid is None:
            return self.reply(401, {"error": "로그인이 필요해요."})
        if path == "/api/auth/logout":
            hosted_auth.logout(self.token())
        elif path == "/api/auth/delete":
            if not hosted_auth.delete_account(uid, password):
                return self.reply(401, {"error": "비밀번호를 확인해 주세요."})
        else:
            return self.reply(404, {"error": "요청을 찾을 수 없어요."})
        return self.account_reply(200, {"ok": True}, clear=not mobile)

    def do_GET(self):
        if urlsplit(self.path).path == "/healthz":
            return self.reply(200, {"ok": True})
        if not self.valid_host():
            return self.reply(403, {"error": "허용되지 않은 주소예요."})
        path = urlsplit(self.path).path
        if HOSTED_URL:
            if path in ("/login.html", "/login.js", "/privacy.html", "/privacy-contact.js"):
                name = path[1:]
                body = (("document.getElementById('contact').textContent = " + json.dumps(os.environ.get("SUPPORT_CONTACT", "서비스 운영자가 공개한 지원 연락처를 이용해 주세요.")) + ";").encode() if name == "privacy-contact.js" else (ROOT / name).read_bytes())
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8" if name.endswith("html") else "text/javascript; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            uid = self.identity()
            if uid is None:
                if path in ("/", "/index.html"):
                    return self.redirect("/login.html")
                return self.reply(401, {"error": "로그인이 필요해요."})
            if path == "/config.js":
                body = ("window.APP_CONFIG = " + json.dumps({"googleClientId": os.environ.get("GOOGLE_WEB_CLIENT_ID", ""), "hosted": True}) + ";").encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
        if path == "/api/status":
            try:
                import importlib.util
                ready = all(importlib.util.find_spec(x) is not None for x in ("whisper", "imageio_ffmpeg", "numpy"))
            except Exception:
                ready = False
            return self.reply(200, {"ready": ready, "engine": "whisper"})
        if path.startswith("/api/jobs/"):
            with LOCK:
                job = JOBS.get(path.rsplit("/", 1)[-1])
                data = {k: v for k, v in job.items() if k != "owner"} if job and (not HOSTED_URL or job.get("owner") == uid) else None
            return self.reply(200 if data else 404, data or {"error": "작업을 찾을 수 없어요."})
        name = ASSETS.get(path)
        if not name:
            return self.reply(404, {"error": "파일을 찾을 수 없어요."})
        asset = ROOT / name
        if path == "/config.js" and (ROOT / "config.local.js").exists():
            asset = ROOT / "config.local.js"
        body = asset.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(name)[0] or "application/octet-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        global BUSY
        path = urlsplit(self.path).path
        origin = self.headers.get("Origin")
        if not self.valid_host():
            return self.reply(403, {"error": "허용되지 않은 주소예요."})
        if HOSTED_URL and path.startswith("/api/auth/"):
            return self.auth_post(path)
        uid = self.identity()
        if uid is None:
            return self.reply(401, {"error": "로그인이 필요해요."})
        if DEV_URL:
            valid_origin = origin == DEV_URL or (not origin and self.headers.get("X-Malssumcut-Client") == "mobile")
        elif HOSTED_URL:
            valid_origin = origin == PUBLIC_URL or (not origin and self.headers.get("Authorization", "").startswith("Bearer "))
        else:
            valid_origin = origin == "http://" + self.headers.get("Host", "") or (not origin and self.headers.get("X-Malssumcut-Client") == "mobile")
        if not valid_origin or self.headers.get("X-Malssumcut-Local") != "1" or path not in ("/api/analyze", "/api/render"):
            return self.reply(403, {"error": "허용되지 않은 요청이에요."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 0 < size <= MAX_BYTES:
            return self.reply(413, {"error": "영상 크기는 2GB 이하여야 해요."})
        ranges = None
        if path == "/api/render":
            try:
                from render_video import validate_ranges
                raw = self.headers.get("X-Malssumcut-Ranges", "")
                if len(raw) > 512:
                    raise ValueError("구간 정보가 너무 길어요.")
                ranges = validate_ranges(json.loads(raw))
            except (ValueError, TypeError) as exc:
                return self.reply(400, {"error": str(exc)})
        with LOCK:
            if BUSY:
                return self.reply(409, {"error": "다른 영상 작업이 진행 중이에요. 잠시 후 다시 시도해 주세요."})
            BUSY = True
        folder = None
        handed_off = False
        try:
            folder = tempfile.mkdtemp(prefix="malssumcut-")
            source = Path(folder) / "source"
            with open(source, "wb") as f:
                remaining = size
                while remaining:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ValueError("incomplete upload")
                    f.write(chunk)
                    remaining -= len(chunk)
            if path == "/api/render":
                from render_video import render
                output = Path(folder) / "combined.mp4"
                render(source, output, ranges)
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(output.stat().st_size))
                self.end_headers()
                with output.open("rb") as f:
                    shutil.copyfileobj(f, self.wfile)
                return
            job_id = uuid.uuid4().hex
            with LOCK:
                if len(JOBS) >= 8:
                    for key in list(JOBS):
                        if JOBS[key]["state"] != "running":
                            del JOBS[key]
                            break
                JOBS[job_id] = {"state": "running", "started": time.time(), "owner": uid}
            threading.Thread(target=run_job, args=(job_id, folder), daemon=True).start()
            handed_off = True
            return self.reply(202, {"job": job_id})
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:
            print("Local video error:", str(exc)[:500], flush=True)
            message = str(exc) if isinstance(exc, ValueError) else "영상을 처리하지 못했어요. 영상 형식과 여유 공간을 확인해 주세요."
            return self.reply(400, {"error": message})
        finally:
            if not handed_off:
                if folder:
                    shutil.rmtree(folder, ignore_errors=True)
                with LOCK:
                    BUSY = False

if __name__ == "__main__":
    bind = urlsplit(DEV_URL).hostname if DEV_URL else ("0.0.0.0" if PUBLIC_URL else "127.0.0.1")
    server = ThreadingHTTPServer((bind, PORT), Handler)
    print(f"말씀컷 {PUBLIC_URL or f'http://localhost:{PORT}'}", flush=True)
    server.serve_forever()
