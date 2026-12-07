"""payments-api: a tiny demo service for SENTINEL, standard library only.

It serves /api/pay, exposes Prometheus metrics, and can be broken on demand:

    POST /chaos/pool-exhaustion   simulate a leaked DB connection pool
    POST /chaos/latency           simulate a slow downstream
    POST /chaos/off               heal without a restart

The broken state lives in memory on purpose: restarting the container is a
real fix, which is exactly the remediation SENTINEL proposes and verifies.
"""

import json
import logging
import random
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("payments-api")

BUCKETS = (0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0)
lock = threading.Lock()
requests_total: dict[str, int] = {}
hist_counts = [0] * (len(BUCKETS) + 1)
hist_sum = 0.0
chaos = {"mode": "off", "since": None}


def observe(status: int, seconds: float) -> None:
    global hist_sum
    with lock:
        requests_total[str(status)] = requests_total.get(str(status), 0) + 1
        hist_sum += seconds
        for i, b in enumerate(BUCKETS):
            if seconds <= b:
                hist_counts[i] += 1
                break
        else:
            hist_counts[-1] += 1


def metrics() -> str:
    with lock:
        lines = [
            "# HELP http_requests_total Requests served, by status.",
            "# TYPE http_requests_total counter",
        ]
        lines += [f'http_requests_total{{status="{s}"}} {n}' for s, n in sorted(requests_total.items())]
        lines += [
            "# HELP http_request_duration_seconds Request latency.",
            "# TYPE http_request_duration_seconds histogram",
        ]
        cum = 0
        for b, c in zip(BUCKETS, hist_counts):
            cum += c
            lines.append(f'http_request_duration_seconds_bucket{{le="{b}"}} {cum}')
        cum += hist_counts[-1]
        lines.append(f'http_request_duration_seconds_bucket{{le="+Inf"}} {cum}')
        lines.append(f"http_request_duration_seconds_sum {hist_sum}")
        lines.append(f"http_request_duration_seconds_count {cum}")
        lines.append(f'demo_chaos_active{{mode="{chaos["mode"]}"}} {0 if chaos["mode"] == "off" else 1}')
    return "\n".join(lines) + "\n"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):  # access logs would drown the interesting ones
        pass

    def send(self, status: int, body: str, ctype: str = "application/json") -> None:
        data = body.encode()
        self.send_response(status)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/metrics":
            return self.send(200, metrics(), "text/plain; version=0.0.4")
        if self.path == "/healthz":
            ok = chaos["mode"] != "pool-exhaustion"
            return self.send(200 if ok else 503, json.dumps({"ok": ok, "chaos": chaos["mode"]}))
        if self.path.startswith("/api/pay"):
            return self.pay()
        self.send(404, '{"error":"not found"}')

    def do_POST(self):
        if self.path.startswith("/chaos/"):
            mode = self.path.removeprefix("/chaos/")
            if mode not in ("pool-exhaustion", "latency", "off"):
                return self.send(400, '{"error":"unknown chaos mode"}')
            chaos.update(mode=mode, since=time.time() if mode != "off" else None)
            log.warning("chaos mode set to %s", mode)
            return self.send(200, json.dumps(chaos))
        if self.path.startswith("/api/pay"):
            return self.pay()
        self.send(404, '{"error":"not found"}')

    def pay(self):
        start = time.perf_counter()
        mode = chaos["mode"]
        status = 200
        if mode == "pool-exhaustion":
            time.sleep(random.uniform(0.8, 2.0))  # waiting on a pool that never frees up
            if random.random() < 0.85:
                status = 500
                log.error(
                    "db: could not acquire connection: pool exhausted (max=20, in_use=20, waiting=%d) "
                    "after 1500ms; leaked connections from refund-worker",
                    random.randint(40, 160),
                )
        elif mode == "latency":
            time.sleep(random.uniform(1.2, 2.5))
            if random.random() < 0.05:
                status = 504
                log.error("upstream fraud-check timed out after 2000ms")
        else:
            time.sleep(random.uniform(0.01, 0.06))
        observe(status, time.perf_counter() - start)
        self.send(status, json.dumps({"ok": status == 200}))


if __name__ == "__main__":
    log.info("payments-api listening on :8080")
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
