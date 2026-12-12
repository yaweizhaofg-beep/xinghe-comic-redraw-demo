"""Local reader for signed Ark video results used by the Pages workbench."""
import json
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ORIGIN = "https://yaweizhaofg-beep.github.io"
HOST = "ark-acg-cn-beijing.tos-cn-beijing.volces.com"
LIMIT = 256 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Reader(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def allowed(self):
        return (self.path == "/video" and self.headers.get("Origin") == ORIGIN
                and self.headers.get("Host") == "127.0.0.1:18769")

    def headers_for_page(self):
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")

    def do_OPTIONS(self):
        if not self.allowed():
            return self.send_error(403)
        self.send_response(204)
        self.headers_for_page()
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_POST(self):
        if not self.allowed() or self.headers.get_content_type() != "application/json":
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 16384:
                raise ValueError()
            url = json.loads(self.rfile.read(size))["url"]
            parsed = urlsplit(url)
            if (parsed.scheme != "https" or parsed.netloc != HOST
                    or not parse_qs(parsed.query).get("X-Tos-Signature")):
                raise ValueError()
            with build_opener(NoRedirect).open(Request(url), timeout=45) as source, tempfile.TemporaryFile() as video:
                while block := source.read(1024 * 1024):
                    if video.tell() + len(block) > LIMIT:
                        raise ValueError()
                    video.write(block)
                self.send_response(200)
                self.headers_for_page()
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", str(video.tell()))
                self.end_headers()
                video.seek(0)
                while block := video.read(1024 * 1024):
                    self.wfile.write(block)
                return
        except HTTPError as error:
            status = error.code if error.code in (403, 404, 410) else 502
        except (URLError, OSError):
            status = 502
        except (TypeError, ValueError, KeyError):
            status = 400
        self.send_response(status)
        self.headers_for_page()
        self.end_headers()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18769), Reader).serve_forever()
