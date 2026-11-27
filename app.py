
# ==========================================
# HYRULE AUDIO CONVERTER V4
# Collector's Guide Edition
# ==========================================

import io
import sqlite3
import secrets
from contextlib import contextmanager
from werkzeug.security import generate_password_hash, check_password_hash
from flask import session
from functools import wraps
import json
import os
import re
import sys
import subprocess
import tempfile
import threading
import imageio_ffmpeg

from pathlib import Path

from urllib.parse import (
    urlparse,
    parse_qs,
    quote
)

from flask import (
    Flask,
    jsonify,
    request,
    send_file,
    render_template
)

from flask_limiter import Limiter
from flask_limiter.util import get_remote_address


# ==========================================
# FLASK KONFIGURATION
# ==========================================

ROOT = Path(__file__).resolve().parent

app = Flask(
    __name__,
    template_folder=str(ROOT / "templates"),
    static_folder=str(ROOT / "static"),
    static_url_path="/static"
)

app.config["MAX_CONTENT_LENGTH"] = 4096

app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0


# ==========================================
# SERVER LIMITIERUNG
# ==========================================

limiter = Limiter(
    get_remote_address,
    app=app,
    storage_uri="memory://"
)

slot = threading.Lock()

ALLOWED_QUALITIES = {"128", "192", "320"}

MAX_DURATION = 600

MAX_FILESIZE = 50 * 1024 * 1024


# ==========================================
# FFMPEG
# ==========================================

FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()

print("FFmpeg gefunden:", FFMPEG_PATH)


# ==========================================
# WEBSITE LADEN
# ==========================================


app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_SECURE=bool(os.environ.get("RENDER")))

@contextmanager
def db():
    url = os.environ.get("DATABASE_URL")
    if url:
        import psycopg
        conn = psycopg.connect(url)
    else:
        if os.environ.get("RENDER"):
            raise RuntimeError("DATABASE_URL fehlt")
        conn = sqlite3.connect(ROOT / "adventure.sqlite3")
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS accounts (email TEXT PRIMARY KEY, name TEXT NOT NULL, password TEXT NOT NULL, seeds INTEGER NOT NULL DEFAULT 0)")
        conn.execute("CREATE TABLE IF NOT EXISTS adventures (email TEXT NOT NULL, title TEXT NOT NULL, quality TEXT NOT NULL, created TEXT NOT NULL)")
        conn.execute("CREATE TABLE IF NOT EXISTS discoveries (email TEXT NOT NULL, spot TEXT NOT NULL, PRIMARY KEY(email,spot))")
        yield lambda sql, args=(): conn.execute(sql.replace("?", "%s") if url else sql, args)
        conn.commit()
    finally:
        conn.close()

def protected(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session.get("email"):
            return jsonify(error="Bitte anmelden."), 401
        return fn(*args, **kwargs)
    return wrapped

@app.before_request
def csrf_guard():
    if request.method == "POST" and request.path.startswith("/api/"):
        if not request.is_json or not secrets.compare_digest(request.headers.get("X-CSRF", ""), session.get("csrf", "missing")):
            return jsonify(error="Sitzung abgelaufen. Bitte neu laden."), 403

@app.get("/api/account")
def account():
    session.setdefault("csrf", secrets.token_hex(24))
    email = session.get("email")
    result = dict(csrf=session["csrf"], user=None)
    if email:
        with db() as q:
            row = q("SELECT name,seeds FROM accounts WHERE email=?", (email,)).fetchone()
            if row:
                result.update(user=row[0], seeds=row[1], journal=[dict(title=r[0],quality=r[1],date=r[2]) for r in q("SELECT title,quality,created FROM adventures WHERE email=? ORDER BY created DESC LIMIT 30", (email,)).fetchall()], discoveries=[r[0] for r in q("SELECT spot FROM discoveries WHERE email=?", (email,)).fetchall()])
    return jsonify(result)

@app.post("/api/auth")
@limiter.limit("10 per minute")
def auth():
    d = request.get_json(silent=True) or {}
    if not isinstance(d, dict): return jsonify(error="Ungültige Anfrage"),400
    email = str(d.get("email", "")).strip().lower()
    password = str(d.get("password", ""))
    name = str(d.get("name", "")).strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email)>254 or not 10<=len(password)<=128:
        return jsonify(error="Gültige E-Mail und Passwort mit 10–128 Zeichen erforderlich."),400
    with db() as q:
        if d.get("register") is True:
            if not 1<=len(name)<=40: return jsonify(error="Name erforderlich."),400
            cursor=q("INSERT INTO accounts(email,name,password) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING", (email,name,generate_password_hash(password)))
            if cursor.rowcount != 1: return jsonify(error="Registrierung nicht möglich."),409
        else:
            row=q("SELECT password FROM accounts WHERE email=?",(email,)).fetchone()
            if not row or not check_password_hash(row[0],password): return jsonify(error="Anmeldung fehlgeschlagen."),401
    session.clear(); session.update(email=email,csrf=secrets.token_hex(24))
    return account()

@app.post("/api/logout")
def logout():
    session.clear(); return jsonify(ok=True)

@app.post("/api/clear")
@protected
def clear():
    with db() as q: q("DELETE FROM adventures WHERE email=?",(session["email"],))
    return account()

@app.post("/api/discover")
@protected
def discover():
    spot=(request.get_json(silent=True) or {}).get("spot")
    if spot not in ("hero","footer","journal"): return jsonify(error="Unbekannter Krog"),400
    with db() as q:
        c=q("INSERT INTO discoveries VALUES(?,?) ON CONFLICT DO NOTHING",(session["email"],spot))
        if c.rowcount: q("UPDATE accounts SET seeds=seeds+1 WHERE email=?",(session["email"],))
    return account()

@app.get("/api/preview")
@protected
@limiter.limit("10 per minute")
def preview():
    url=normalize(request.args.get("url"))
    if not url: return jsonify(error="Ungültiger Link"),400
    try:
        info=json.loads(subprocess.run(base_command()+["--skip-download","--dump-single-json","--",url],capture_output=True,text=True,check=True,timeout=25).stdout)
        return jsonify(title=info.get("title"),duration=info.get("duration"))
    except Exception:
        return jsonify(error="Vorschau nicht verfügbar"),502


@app.get("/")
def index():

    return render_template("index.html")


# CSS und JavaScript werden automatisch
# aus dem Ordner "static" geladen.


# ==========================================
# SERVERSTATUS
# ==========================================

@app.get("/api/health")
def health():

    return jsonify({

        "status": "online",

        "name": "Hyrule Audio Converter",

        "version": "4.0"

    })


# ==========================================
# YOUTUBE-LINK ÜBERPRÜFEN
# ==========================================

def normalize(value):

    try:

        if not isinstance(value, str):

            return None

        url = urlparse(value.strip())

        if url.scheme != "https":

            return None

        if url.username or url.password:

            return None

        if url.port not in (None, 443):

            return None

        video_id = ""


        # YouTube-Kurzlinks

        if url.hostname == "youtu.be":

            video_id = url.path.strip("/")


        # Normale YouTube-Links

        elif url.hostname in (

            "youtube.com",

            "www.youtube.com",

            "m.youtube.com"

        ):

            if url.path == "/watch":

                video_id = parse_qs(
                    url.query
                ).get("v", [""])[0]


            # YouTube Shorts

            elif url.path.startswith("/shorts/"):

                video_id = url.path.split("/")[2]

        else:

            return None


        # Video-ID überprüfen

        if re.fullmatch(
            r"[A-Za-z0-9_-]{11}",
            video_id
        ):

            return (
                "https://www.youtube.com/watch?v="
                + video_id
            )

        return None

    except (
        ValueError,
        TypeError,
        AttributeError,
        IndexError
    ):

        return None


# ==========================================
# YT-DLP GRUNDKONFIGURATION
# ==========================================

def base_command():

    return [

        sys.executable,

        "-m",

        "yt_dlp",

        "--ffmpeg-location",

        FFMPEG_PATH,

        "--ignore-config",

        "--no-playlist",

        "--no-cache-dir",

        "--socket-timeout",

        "30",

        "--retries",

        "2"

    ]


# ==========================================
# MP3-KONVERTIERUNG
# ==========================================

@app.post("/api/convert")
@limiter.limit("5 per hour")
@protected
def convert():

    data = request.get_json(silent=True)


    # Anfrage überprüfen

    if not isinstance(data, dict):

        return jsonify(

            error="Ungültige Anfrage."

        ), 400


    # Nutzungsrechte überprüfen

    if data.get("rights") is not True:

        return jsonify(

            error="Bitte bestätige deine Nutzungsrechte."

        ), 400


    # YouTube-Link überprüfen

    url = normalize(data.get("url"))

    if not url:

        return jsonify(

            error="Ungültiger YouTube-Link."

        ), 400


    # Audioqualität überprüfen

    quality = str(data.get("quality", "192"))

    if quality not in ALLOWED_QUALITIES:

        return jsonify(

            error="Ungültige Audioqualität."

        ), 400


    # Gleichzeitige Konvertierungen begrenzen

    if not slot.acquire(blocking=False):

        return jsonify(

            error="Der Schrein ist gerade belegt."

        ), 503


    try:

        print("")

        print("Neue Konvertierungsanfrage:", url)

        print("Audioqualität:", quality)


        # ==================================
        # VIDEOINFORMATIONEN ABRUFEN
        # ==================================

        metadata_command = base_command() + [

            "--skip-download",

            "--dump-single-json",

            "--",

            url

        ]

        metadata = subprocess.run(

            metadata_command,

            capture_output=True,

            text=True,

            check=True,

            timeout=90

        )

        info = json.loads(metadata.stdout)

        duration = info.get("duration")

        title = str(

            info.get("title") or "Hyrule Audio"

        )[:180]

        print("Videotitel:", title)

        print("Videolänge:", duration)


        # ==================================
        # VIDEOLÄNGE ÜBERPRÜFEN
        # ==================================

        if (

            not isinstance(duration, (int, float))

            or duration <= 0

            or duration > MAX_DURATION

            or info.get("is_live")

        ):

            return jsonify(

                error=(
                    "Das Video darf maximal "
                    "10 Minuten lang sein."
                )

            ), 400


        # ==================================
        # TEMPORÄREN ORDNER ERSTELLEN
        # ==================================

        with tempfile.TemporaryDirectory(
            prefix="hyrule_"
        ) as folder:

            source_template = str(

                Path(folder) / "source.%(ext)s"

            )


            # ==============================
            # AUDIO HERUNTERLADEN
            # ==============================

            command = base_command() + [

                "--max-filesize",

                "50M",

                "--match-filter",

                "duration <= 600 & !is_live",

                "-f",

                "bestaudio",

                "-o",

                source_template,

                "--",

                url

            ]

            print("Audio wird heruntergeladen ...")

            subprocess.run(

                command,

                capture_output=True,

                text=True,

                check=True,

                timeout=180

            )


            # ==============================
            # AUDIODATEI FINDEN
            # ==============================

            source_files = [

                file

                for file in Path(folder).glob("source.*")

                if file.is_file()

                and file.suffix not in (
                    ".part",
                    ".ytdl",
                    ".json"
                )

            ]

            if len(source_files) != 1:

                return jsonify(

                    error="Keine eindeutige Audiodatei gefunden."

                ), 422

            source_path = source_files[0]

            if source_path.stat().st_size > MAX_FILESIZE:

                return jsonify(

                    error="Die Audiodatei ist zu gross."

                ), 422


            # ==============================
            # MP3 MIT FFMPEG ERSTELLEN
            # ==============================

            mp3_path = Path(folder) / "audio.mp3"

            ffmpeg_command = [

                FFMPEG_PATH,

                "-nostdin",

                "-y",

                "-i",

                str(source_path),

                "-vn",

                "-t",

                str(MAX_DURATION),

                "-codec:a",

                "libmp3lame",

                "-b:a",

                quality + "k",

                str(mp3_path)

            ]

            print("Audio wird konvertiert ...")

            subprocess.run(

                ffmpeg_command,

                capture_output=True,

                text=True,

                check=True,

                timeout=120

            )


            # ==============================
            # MP3-DATEI ÜBERPRÜFEN
            # ==============================

            if not mp3_path.is_file():

                return jsonify(

                    error="MP3 konnte nicht erstellt werden."

                ), 500

            size = mp3_path.stat().st_size

            if size == 0 or size > MAX_FILESIZE:

                return jsonify(

                    error="Ungültige MP3-Dateigrösse."

                ), 422


            # ==============================
            # MP3 AN BROWSER SENDEN
            # ==============================

            audio_data = io.BytesIO(

                mp3_path.read_bytes()

            )

            response = send_file(

                audio_data,

                mimetype="audio/mpeg",

                as_attachment=True,

                download_name="hyrule-audio.mp3"

            )

            response.headers["X-Audio-Title"] = quote(

                title,

                safe=""

            )

            response.headers["Cache-Control"] = "no-store"

            print("Konvertierung erfolgreich:", title)

            from datetime import datetime, timezone
            with db() as q:
                q("UPDATE accounts SET seeds=seeds+1 WHERE email=?", (session["email"],))
                q("INSERT INTO adventures VALUES(?,?,?,?)", (session["email"],title,quality,datetime.now(timezone.utc).isoformat()))
            return response


    # ======================================
    # ZEITLIMIT
    # ======================================

    except subprocess.TimeoutExpired:

        print("FEHLER: Zeitlimit überschritten.")

        return jsonify(

            error="Die Konvertierung hat zu lange gedauert."

        ), 504


    # ======================================
    # YT-DLP UND FFMPEG FEHLER
    # ======================================

    except subprocess.CalledProcessError as error:

        details = error.stderr or ""

        print("")

        print("KONVERTIERUNGSFEHLER:")

        print(details)

        message = details.lower()


        if "sign in" in message or "bot" in message:

            return jsonify(

                error=(
                    "YouTube verlangt eine Anmeldung "
                    "oder blockiert die Anfrage."
                )

            ), 502


        if "private video" in message:

            return jsonify(

                error="Dieses Video ist privat."

            ), 502


        if "unavailable" in message:

            return jsonify(

                error="Dieses Video ist nicht verfügbar."

            ), 502


        if "javascript" in message:

            return jsonify(

                error=(
                    "Eine unterstützte JavaScript-Laufzeit "
                    "wird benötigt. Überprüfe das Terminal."
                )

            ), 502


        if error.cmd and error.cmd[0] == FFMPEG_PATH:

            return jsonify(

                error="Fehler bei der FFmpeg-Audioverarbeitung."

            ), 500


        return jsonify(

            error=(
                "Konvertierung fehlgeschlagen. "
                "Weitere Informationen stehen im Terminal."
            )

        ), 502


    # ======================================
    # ALLGEMEINE FEHLER
    # ======================================

    except Exception:

        app.logger.exception(

            "Konvertierung fehlgeschlagen"

        )

        return jsonify(

            error=(
                "Ein unerwarteter Serverfehler "
                "ist aufgetreten."
            )

        ), 500


    finally:

        slot.release()


# ==========================================
# RATE LIMIT FEHLERMELDUNG
# ==========================================

@app.errorhandler(429)
def rate_limit(error):

    return jsonify(

        error=(
            "Deine Ausdauer ist aufgebraucht. "
            "Versuche es später erneut."
        )

    ), 429


# ==========================================
# ANFRAGE ZU GROSS
# ==========================================

@app.errorhandler(413)
def request_too_large(error):

    return jsonify(

        error="Die Anfrage ist zu gross."

    ), 413


# ==========================================
# SERVER STARTEN
# ==========================================

if __name__ == "__main__":

    port = int(os.environ.get("PORT", 8080))

    print("")

    print("========================================")

    print("    HYRULE AUDIO CONVERTER V4")

    print("    COLLECTOR'S GUIDE EDITION")

    print("========================================")

    print("")

    print(f"Website: http://127.0.0.1:{port}")

    print("")

    app.run(

        host="127.0.0.1",

        port=port,

        debug=False,

        threaded=True

    )