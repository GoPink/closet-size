"""Serve only the closet app and its local test pages on IPv4 loopback."""

from argparse import ArgumentParser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[1]
FILES = frozenset({
    "index.html", "manifest.webmanifest", "sw.js", "css/style.css",
    "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/db.js",
    "js/extract.js", "js/images.js", "js/measures.js", "js/recommend.js", "js/records.js", "js/sizeParser.js",
    "tools/parser-test.html", "tools/ui-test.html", "tools/shot.html",
    "tools/backup-test.html", "tools/capture-test.html", "tools/fixtures/size-chart.png",
})


class ClosetHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        port = self.server.server_port
        hosts = self.headers.get_all("Host", [])
        if len(hosts) != 1 or hosts[0].lower() not in {f"localhost:{port}", f"127.0.0.1:{port}"}:
            self.send_error(HTTPStatus.FORBIDDEN)
            return None

        try:
            request = urlsplit(self.path)
            relative = "index.html" if request.path == "/" else request.path.removeprefix("/")
            path = ROOT / relative
            allowed = not request.scheme and not request.netloc and relative in FILES and path.resolve() == path and path.is_file()
        except (OSError, RuntimeError, ValueError):
            allowed = False
        if not allowed:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None

        self.path = f"/{relative}"
        return super().send_head()

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), lambda *a: ClosetHandler(*a, directory=ROOT)) as server:
        print(f"http://localhost:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
