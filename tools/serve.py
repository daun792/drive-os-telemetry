"""Serve the built app with portable JavaScript MIME types, including Windows."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

class AppHandler(SimpleHTTPRequestHandler):
    # Windows registry associations can otherwise classify .js as text/plain.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.wasm': 'application/wasm',
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args()
    directory = ROOT / 'dist'
    if not (directory / 'index.html').is_file():
        raise SystemExit('dist/index.html이 없습니다. 먼저 npm run build를 실행하세요.')
    server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(AppHandler, directory=str(directory)))
    print(f'Drive OS: http://127.0.0.1:{args.port}/#/logs', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == '__main__':
    main()
