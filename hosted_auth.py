"""Small persistent account store for the optional hosted beta."""
import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from pathlib import Path

DATA = Path(os.environ.get("MALSSUMCUT_DATA_DIR", "./data"))

def connect():
    DATA.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DATA / "accounts.sqlite3", timeout=15)
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, password BLOB NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL)")
    return db

def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)

def authenticate(email, password, register=False):
    email = email.strip().lower()
    if len(email) > 254 or "@" not in email or not 12 <= len(password) <= 128:
        return None
    with connect() as db:
        if register:
            salt = secrets.token_bytes(16)
            try:
                db.execute("INSERT INTO users(email,salt,password) VALUES(?,?,?)", (email, salt, derive(password, salt)))
            except sqlite3.IntegrityError:
                return None
        row = db.execute("SELECT id,salt,password FROM users WHERE email=?", (email,)).fetchone()
        if not row:
            derive(password, b"missing-user-123")
            return None
        if not hmac.compare_digest(derive(password, row[1]), row[2]):
            return None
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))
        db.execute("INSERT INTO sessions VALUES(?,?,?)", (hashlib.sha256(token.encode()).hexdigest(), row[0], int(time.time()) + 86400 * 14))
        return token

def user_id(token):
    if not token or len(token) > 128:
        return None
    with connect() as db:
        row = db.execute("SELECT user_id FROM sessions WHERE token=? AND expires>?", (hashlib.sha256(token.encode()).hexdigest(), int(time.time()))).fetchone()
        return row[0] if row else None

def logout(token):
    with connect() as db:
        db.execute("DELETE FROM sessions WHERE token=?", (hashlib.sha256(token.encode()).hexdigest(),))

def delete_account(uid, password):
    if not 12 <= len(password) <= 128:
        return False
    with connect() as db:
        row = db.execute("SELECT salt,password FROM users WHERE id=?", (uid,)).fetchone()
        if not row or not hmac.compare_digest(derive(password, row[0]), row[1]):
            return False
        db.execute("DELETE FROM users WHERE id=?", (uid,))
        return True
