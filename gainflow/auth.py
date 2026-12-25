"""Single-user sign in. The session is a signed cookie; nothing is stored per session."""
import hashlib
import hmac
import logging
import os
import time

from sqlalchemy import text
from starlette.requests import cookie_parser
from starlette.responses import JSONResponse, RedirectResponse, Response

from . import database

COOKIE = "gainflow_session"
LIFETIME = 30 * 24 * 3600
RENEW_AFTER = 24 * 3600

user = os.getenv("LOGIN_USER") or "admin"
password = os.getenv("LOGIN_PASSWORD", "")
# The placeholder in the README is public, so it counts as no password.
configured = password.strip() not in ("", "change-me")
key = None


def startup():
    global key
    if not configured:
        logging.warning("LOGIN_PASSWORD is not set or is still 'change-me': the web interface is locked. "
                        "Set it in the compose file and recreate the container.")
        return
    with database.engine.connect() as conn:
        secret = conn.scalar(text("SELECT session_key FROM settings WHERE id=1"))
    # Changing the user or the password ends every session.
    key = hmac.digest(bytes.fromhex(secret), f"{user}\0{password}".encode(), "sha256")


def matches(given_user, given_password):
    # Compare both, so timing does not tell which one is wrong.
    same_user = hmac.compare_digest(given_user.encode(), user.encode())
    same_password = hmac.compare_digest(given_password.encode(), password.encode())
    return configured and same_user and same_password


def signature(issued):
    return hmac.new(key, issued.encode(), hashlib.sha256).hexdigest()


def age(cookie):
    """Seconds since a valid session was issued, otherwise None."""
    issued, _, signed = cookie.partition(".")
    if key is None or not hmac.compare_digest(signed.encode(), signature(issued).encode()):
        return None
    elapsed = time.time() - int(issued)
    return elapsed if elapsed < LIFETIME else None


def sign_in(response):
    issued = str(int(time.time()))
    # Lax keeps links from other sites working; their requests never carry the cookie.
    response.set_cookie(COOKIE, f"{issued}.{signature(issued)}", max_age=LIFETIME,
                        httponly=True, samesite="lax")


def sign_out(response):
    response.delete_cookie(COOKIE, httponly=True, samesite="lax")


class RequireSession:
    """Plain ASGI, so the event stream is passed through unbuffered."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        cookies = b"; ".join(value for name, value in scope["headers"] if name == b"cookie")
        elapsed = age(cookie_parser(cookies.decode("latin-1")).get(COOKIE, ""))

        if path == "/login" and elapsed is not None:
            return await RedirectResponse("/", 303)(scope, receive, send)
        if path in ("/login", "/api/login") or path.startswith("/static/"):
            return await self.app(scope, receive, send)
        if elapsed is None:
            response = (RedirectResponse("/login", 303) if path == "/"
                        else JSONResponse({"detail": "Sign in required"}, 401))
            return await response(scope, receive, send)
        if elapsed < RENEW_AFTER or path == "/api/logout":
            return await self.app(scope, receive, send)

        renewed = Response()
        sign_in(renewed)
        cookie = next(header for header in renewed.raw_headers if header[0] == b"set-cookie")

        async def send_renewed(message):
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*message.get("headers", ()), cookie]}
            await send(message)

        await self.app(scope, receive, send_renewed)
