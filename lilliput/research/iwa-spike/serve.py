# Dev server for the IWA "install from URL" developer path. Serves ./app on 127.0.0.1:8471.
import http.server, functools, sys
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.json': 'application/json'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
d = sys.argv[1] if len(sys.argv) > 1 else 'app'
http.server.ThreadingHTTPServer(('127.0.0.1', 8471), functools.partial(H, directory=d)).serve_forever()
