#!/usr/bin/env python3
"""Local server for Map Animator. Run: python3 serve.py  then open http://localhost:8765"""
import http.server, socketserver, sys, os

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def log_message(self, *a):
        pass
    def do_GET(self):
        # same rewrite as vercel.json: Google Maps paths open go.html (it reads the address itself)
        if '/maps/' in self.path.split('?')[0]:
            self.path = '/go.html'
        return super().do_GET()

socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
    print(f"Map Animator running at http://localhost:{PORT}")
    httpd.serve_forever()
