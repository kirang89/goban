"""Serves the built site the way GitHub Pages does, for previews: /docs/guide/board serves
board.html, and nothing is cached. Usage: python3 scripts/serve-site.py [folder] [port] [host]
The host defaults to 127.0.0.1; pass 0.0.0.0 to reach the preview from other devices on the network."""
import functools
import http.server
import os
import sys

folder = sys.argv[1] if len(sys.argv) > 1 else '_site'
port = int(sys.argv[2]) if len(sys.argv) > 2 else 8770
host = sys.argv[3] if len(sys.argv) > 3 else '127.0.0.1'


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        local = super().translate_path(path)
        if not os.path.exists(local) and os.path.exists(local + '.html'):
            return local + '.html'
        return local

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


print(f'Serving {folder} at http://{host}:{port}/')
http.server.ThreadingHTTPServer((host, port), functools.partial(Handler, directory=folder)).serve_forever()
