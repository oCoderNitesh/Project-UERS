"""Open an existing workspace server, or start it together with the browser."""
import json, os, subprocess, sys, urllib.request, urllib.error, webbrowser
from pathlib import Path
port = int(os.environ.get("UERS_PORT", "8765"))
url = f"http://127.0.0.1:{port}"
try:
    with urllib.request.urlopen(url + "/api/health", timeout=2) as response:
        health = json.load(response)
    if health.get("ok") and health.get("database") == "operations.sqlite3":
        webbrowser.open(url)
        raise SystemExit(0)
except (urllib.error.URLError, TimeoutError, ValueError, OSError):
    pass
raise SystemExit(subprocess.call([sys.executable, str(Path(__file__).with_name("server.py")), "--open"]))
