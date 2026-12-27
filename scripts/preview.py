"""Serve the static build with the same dashboard route and headers as Vercel."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "vercel.json").read_text())
ROUTES = {item["source"]: item["destination"] for item in CONFIG["rewrites"]}


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        self.path = ROUTES.get(path, path)
        super().do_GET()

    def end_headers(self):
        for item in CONFIG["headers"][0]["headers"]:
            self.send_header(item["key"], item["value"])
        super().end_headers()


if __name__ == "__main__":
    handler = partial(Handler, directory=str(ROOT / "dist"))
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
