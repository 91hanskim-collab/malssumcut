import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

class HostedServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            cls.port = sock.getsockname()[1]
        env = dict(os.environ, PORT=str(cls.port), MALSSUMCUT_PUBLIC_URL="https://example.test", MALSSUMCUT_DATA_DIR=cls.tmp.name)
        cls.proc = subprocess.Popen([sys.executable, str(ROOT / "local_server.py")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1", cls.port), timeout=.1):
                    break
            except OSError:
                time.sleep(.05)
        else:
            raise RuntimeError("server failed to start")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)
        cls.tmp.cleanup()

    def request(self, path, data=None, headers=None):
        h = {"Host": "example.test", **(headers or {})}
        if data is not None:
            h["Content-Type"] = "application/json"
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}" + path,
            data=json.dumps(data).encode() if data is not None else None, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=5) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def test_account_and_access(self):
        self.assertEqual(self.request("/api/status")[0], 401)
        self.assertEqual(self.request("/api/auth/register", {"email":"test@example.test","password":"long-test-password"})[0], 403)
        mobile = {"X-Malssumcut-Client":"mobile"}
        code, body = self.request("/api/auth/register", {"email":"test@example.test","password":"long-test-password"}, mobile)
        self.assertEqual(code, 200)
        token = json.loads(body)["token"]
        auth = {"Authorization":"Bearer " + token}
        self.assertEqual(self.request("/api/status", headers=auth)[0], 200)
        self.assertEqual(self.request("/api/auth/delete", {"password":"wrong-password"}, {**auth, **mobile})[0], 401)
        self.assertEqual(self.request("/api/auth/delete", {"password":"long-test-password"}, {**auth, **mobile})[0], 200)
        self.assertEqual(self.request("/api/status", headers=auth)[0], 401)

if __name__ == "__main__":
    unittest.main()
