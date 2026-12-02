"""Serve a project-local build. The preview service can supply its host and port."""
import argparse
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from build_arena import build, DIST

parser = argparse.ArgumentParser()
parser.add_argument("--host", "--bind", default=os.environ.get("HOST", "0.0.0.0"))
parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3000")))
parser.add_argument("--strictPort", action="store_true", help=argparse.SUPPRESS)
args = parser.parse_args()
build()
server = ThreadingHTTPServer((args.host, args.port), partial(SimpleHTTPRequestHandler, directory=DIST))
print(f"競技場已啟動，連接埠 {server.server_port}", flush=True)
server.serve_forever()
