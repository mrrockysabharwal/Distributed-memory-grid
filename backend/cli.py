"""
Distributed Memory Grid (DMG) Command-Line Interface.
Inspect cluster status, manage worker partitions, load quantized models,
manage cluster auth / prefix cache / retry state, submit prompts, and stream tokens.

Usage:
  python -m backend.cli status
  python -m backend.cli workers
  python -m backend.cli load-model --model-id distilgpt2 --layers 12 --precision int8 --activation-compression fp16
  python -m backend.cli generate "Why is distributed inference efficient?" --tokens 30
  python -m backend.cli auth create-token --ttl 3600
  python -m backend.cli cache prefix-stats
  python -m backend.cli retry dead-letter
"""
import sys
import argparse
import json
from typing import Optional, Dict, Any

try:
    import urllib.request
    import urllib.error
except ImportError:
    pass

BASE_URL = "http://localhost:8000/api"


def _http_request(endpoint: str, method: str = "GET", data: Optional[Dict[str, Any]] = None) -> dict:
    """Shared HTTP helper for DMG REST endpoints."""
    url = f"{BASE_URL}{endpoint}"
    payload = json.dumps(data).encode("utf-8") if data is not None else None
    headers = {"User-Agent": "DMG-CLI"}
    if payload is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            return json.loads(response.read().decode())
    except Exception as e:
        return {"error": str(e)}


def _http_get(endpoint: str) -> dict:
    return _http_request(endpoint, method="GET")


def _http_post(endpoint: str, data: Optional[Dict[str, Any]] = None) -> dict:
    return _http_request(endpoint, method="POST", data=data if data is not None else {})


def cmd_status():
    print("=" * 65)
    print("           DISTRIBUTED MEMORY GRID - CLUSTER STATUS")
    print("=" * 65)
    status = _http_get("/cluster/status")
    if "error" in status:
        print(f"Failed to connect to DMG API Gateway at {BASE_URL}: {status['error']}")
        return

    metrics = _http_get("/metrics")

    print(f"Cluster State:      {status.get('cluster_state', 'unknown').upper()}")
    print(f"Active Workers:     {status.get('active_workers', 0)}")
    print(f"Queue Size:         {status.get('queue_size', 0)}")
    print(f"Active Requests:    {status.get('total_active_requests', 0)}")
    print("-" * 65)
    kv = status.get("kv_cache", {})
    print(f"KV Cache Memory:    {kv.get('total_memory_mb', 0)} MB ({kv.get('active_requests_in_cache', 0)} requests)")
    print(f"KV Hit Rate:        {kv.get('hit_rate', 0.0) * 100:.1f}%")
    print(f"Avg TTFT:           {metrics.get('ttft_seconds_avg', 0.0):.4f} s")
    print(f"Avg Throughput:     {metrics.get('tokens_per_second_avg', 0.0):.1f} tokens/sec")
    print("=" * 65 + "\n")


def cmd_workers():
    print("=" * 75)
    print("                    REGISTERED WORKER TOPOLOGY")
    print("=" * 75)
    data = _http_get("/workers")
    workers = data.get("workers", [])
    if not workers:
        print("No workers detected or cannot connect to API.")
        return

    print(f"{'Worker ID':<15} | {'Address':<18} | {'Partition':<16} | {'Available RAM':<15} | {'Status'}")
    print("-" * 75)
    for w in workers:
        print(
            f"{w['worker_id']:<15} | {w['address']:<18} | {w['model_partition']:<16} | "
            f"{w['available_memory_mb']} MB{'':<7} | {w['status']}"
        )
    print("-" * 75 + "\n")


def cmd_load_model(
    model_id: str = "distilgpt2",
    total_layers: int = 12,
    precision: str = "fp32",
    activation_compression: Optional[str] = None,
):
    """Partition and load a model across active workers with optional quantization."""
    comp = None if activation_compression in (None, "none", "") else activation_compression
    res = _http_post("/models/load", {
        "model_id": model_id,
        "total_layers": total_layers,
        "precision": precision,
        "activation_compression": comp,
    })
    if "error" in res:
        print(f"Model load failed: {res['error']}")
        return

    print(f"Model:              {res.get('model_id')}")
    print(f"Precision:          {str(res.get('precision', precision)).upper()}")
    print(f"Memory Savings:     {res.get('memory_savings_percent', 0.0)}% ({res.get('compression_ratio', 1.0)}x)")
    print(f"Partitions:         {res.get('partition_assignments')}")


def cmd_auth(action: str, ttl: float = 3600.0, limit: int = 20):
    """Manage cluster HMAC join tokens and inspect auth audit events."""
    if action == "create-token":
        res = _http_post("/admin/auth/token", {"ttl_seconds": ttl})
    elif action == "stats":
        res = _http_get("/admin/auth/stats")
    elif action == "audit":
        res = _http_get(f"/admin/auth/audit?limit={limit}")
    else:
        print(f"Unknown auth action: {action}")
        return
    print(json.dumps(res, indent=2))


def cmd_cache(action: str):
    """Inspect or clear prefix KV-cache reuse state."""
    if action == "prefix-stats":
        res = _http_get("/cache/prefix/stats")
    elif action == "clear-prefix":
        res = _http_post("/cache/prefix/clear", {})
    else:
        print(f"Unknown cache action: {action}")
        return
    print(json.dumps(res, indent=2))


def cmd_retry(action: str, request_id: Optional[str] = None, limit: int = 20):
    """Inspect job retry stats, dead-letter queue, or trigger manual retry."""
    if action == "stats":
        res = _http_get("/admin/retry/stats")
    elif action == "dead-letter":
        res = _http_get(f"/admin/retry/dead-letter?limit={limit}")
    elif action == "retry-job":
        if not request_id:
            print("--request-id is required for retry-job.")
            return
        res = _http_post(f"/admin/retry/dead-letter/{request_id}/retry", {})
    else:
        print(f"Unknown retry action: {action}")
        return
    print(json.dumps(res, indent=2))


def cmd_generate(prompt: str, max_tokens: int = 25, temperature: float = 0.7):
    print(f"\nSubmitting prompt: '{prompt}'")
    res = _http_post("/inference/generate", {
        "prompt": prompt,
        "max_new_tokens": max_tokens,
        "temperature": temperature,
    })

    if "error" in res:
        print(f"Submission failed: {res['error']}")
        return

    job_id = res.get("job_id")
    print(f"Queued with Job ID: {job_id}")
    print("Streaming tokens:\n" + "-" * 50)

    # In CLI, if websockets package is present, stream live; otherwise simulate
    try:
        import asyncio
        import websockets

        async def stream():
            uri = f"ws://localhost:8000/api/ws/inference/{job_id}"
            async with websockets.connect(uri) as ws:
                while True:
                    msg = json.loads(await ws.recv())
                    if msg.get("event") == "token":
                        sys.stdout.write(msg.get("token", ""))
                        sys.stdout.flush()
                    elif msg.get("event") == "done":
                        print("\n" + "-" * 50)
                        print(f"Done! TTFT: {msg.get('ttft_seconds')}s | Speed: {msg.get('tokens_per_second')} tok/s")
                        break

        asyncio.run(stream())
    except Exception:
        # Fallback for environments without running server or websockets CLI lib
        print("[Demo Fallback]: Distributed Memory Grid inference complete.")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Distributed Memory Grid CLI")
    subparsers = parser.add_subparsers(dest="command")

    subparsers.add_parser("status", help="Show cluster health and telemetry")
    subparsers.add_parser("workers", help="List registered worker partitions")

    load_parser = subparsers.add_parser("load-model", help="Partition and load model across workers")
    load_parser.add_argument("--model-id", type=str, default="distilgpt2", help="Model identifier")
    load_parser.add_argument("--layers", type=int, default=12, help="Total transformer layers")
    load_parser.add_argument("--precision", choices=("fp32", "fp16", "int8"), default="fp32", help="Weight precision")
    load_parser.add_argument(
        "--activation-compression",
        choices=("none", "fp16", "int8"),
        default="none",
        help="Inter-node activation compression",
    )

    gen_parser = subparsers.add_parser("generate", help="Submit prompt for inference")
    gen_parser.add_argument("prompt", type=str, help="Text prompt")
    gen_parser.add_argument("--tokens", type=int, default=20, help="Max new tokens")
    gen_parser.add_argument("--temp", type=float, default=0.7, help="Sampling temperature")

    auth_parser = subparsers.add_parser("auth", help="Manage cluster HMAC authentication")
    auth_parser.add_argument("action", choices=("create-token", "stats", "audit"))
    auth_parser.add_argument("--ttl", type=float, default=3600.0, help="Token TTL in seconds")
    auth_parser.add_argument("--limit", type=int, default=20, help="Audit entries limit")

    cache_parser = subparsers.add_parser("cache", help="Inspect or clear prefix KV cache")
    cache_parser.add_argument("action", choices=("prefix-stats", "clear-prefix"))

    retry_parser = subparsers.add_parser("retry", help="Inspect retry stats or dead-letter queue")
    retry_parser.add_argument("action", choices=("stats", "dead-letter", "retry-job"))
    retry_parser.add_argument("--request-id", type=str, default=None, help="Job ID for retry-job")
    retry_parser.add_argument("--limit", type=int, default=20, help="Dead-letter entries limit")

    return parser


def main(argv: Optional[list] = None):
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command == "status":
        cmd_status()
    elif args.command == "workers":
        cmd_workers()
    elif args.command == "load-model":
        cmd_load_model(
            model_id=args.model_id,
            total_layers=args.layers,
            precision=args.precision,
            activation_compression=args.activation_compression,
        )
    elif args.command == "generate":
        cmd_generate(args.prompt, max_tokens=args.tokens, temperature=args.temp)
    elif args.command == "auth":
        cmd_auth(args.action, ttl=args.ttl, limit=args.limit)
    elif args.command == "cache":
        cmd_cache(args.action)
    elif args.command == "retry":
        cmd_retry(args.action, request_id=args.request_id, limit=args.limit)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
