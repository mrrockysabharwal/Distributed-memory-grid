"""
Integration tests for runtime wiring of:
1. HMAC WorkerNode <-> MasterController authentication
2. GenerationEngine <-> PrefixCacheManager + KVCacheManager integration
3. GenerationEngine <-> JobRetryManager checkpointing & failure recovery
4. REST API endpoints for auth, prefix cache, and retry/DLQ
5. CLI command parsing and execution for new subcommands
"""
import time
import numpy as np
import pytest
from fastapi import HTTPException

from backend.master.controller import MasterController
from backend.worker.worker_node import WorkerNode
from backend.inference.kv_cache import KVCacheManager
from backend.inference.prefix_cache import PrefixCacheManager
from backend.inference.job_retry import JobRetryManager, RetryPolicy, RetryReason
from backend.inference.generation import GenerationEngine
from backend.api.schemas import JoinTokenRequest, WorkerAuthRequest
from backend.api.routes import (
    cluster,
    create_join_token,
    authenticated_worker_register,
    get_auth_audit,
    get_auth_stats,
    get_prefix_cache_stats,
    clear_prefix_cache,
    get_retry_stats,
    get_dead_letter_queue,
    retry_dead_lettered_job,
)
from backend import cli


class _DummyTokenizer:
    eos_token_id = 999

    def encode(self, text, **kwargs):
        return np.array([[ord(c) % 50 + 1 for c in text]])

    def decode(self, token_ids):
        return f"t{token_ids[0]} "


def test_worker_node_hmac_auth_with_master_controller():
    """WorkerNode with valid token/secret joins; missing/bad credentials are rejected."""
    secret = "cluster-super-secret"
    master = MasterController(total_model_layers=8, master_secret=secret, require_auth=True)

    # 1. Worker without credentials is rejected
    bad_worker = WorkerNode(worker_id="rogue-worker", port=50061)
    bad_worker.connect_to_master(master)
    assert bad_worker.register() is False
    assert bad_worker.executor is None

    # 2. Worker with valid join token + matching secret registers and loads layers
    token = master.auth_manager.create_join_token(ttl_seconds=600)
    good_worker = WorkerNode(
        worker_id="auth-worker-1",
        port=50062,
        auth_token=token,
        master_secret=secret,
    )
    good_worker.connect_to_master(master)
    assert good_worker.register() is True
    assert good_worker.assigned_layers == (0, 7)
    assert good_worker.executor is not None
    assert master.auth_manager.is_worker_authorized("auth-worker-1") is True


def test_generation_engine_prefix_cache_reuse():
    """GenerationEngine caches prompt KV states on first run and skips prefix on second run."""
    kv_mgr = KVCacheManager()
    prefix_mgr = PrefixCacheManager(kv_cache_mgr=kv_mgr, min_prefix_length=4)
    seen_input_lengths = []

    def forward_with_kv(curr_input, request_id="", is_prefill=True):
        seq_len = curr_input.shape[-1] if hasattr(curr_input, "shape") else len(curr_input)
        seen_input_lengths.append((request_id, is_prefill, seq_len))
        if seq_len > 1 or is_prefill:
            k = np.ones((1, 2, seq_len, 4), dtype=np.float32)
            v = np.ones((1, 2, seq_len, 4), dtype=np.float32)
            kv_mgr.update_cache(request_id, 0, (k, v))
        logits = np.zeros((1, 1, 60), dtype=np.float32)
        logits[0, 0, 5] = 8.0
        return logits

    engine = GenerationEngine(
        tokenizer=_DummyTokenizer(),
        pipeline_forward_fn=forward_with_kv,
        kv_cache_mgr=kv_mgr,
        prefix_cache_mgr=prefix_mgr,
    )

    # First run: prompt len 8 -> full prefill of 8 tokens, stores prefix
    out1 = engine.generate("abcdefgh", max_new_tokens=2, temperature=0.0, request_id="p-req-1")
    assert len(out1) == 2
    assert engine.last_run_stats["prefix_cache_hit"] is False
    assert seen_input_lengths[0] == ("p-req-1", True, 8)

    # Second run with longer prompt sharing "abcdefgh" prefix (len 10)
    out2 = engine.generate("abcdefghij", max_new_tokens=2, temperature=0.0, request_id="p-req-2")
    assert len(out2) == 2
    assert engine.last_run_stats["prefix_cache_hit"] is True
    assert engine.last_run_stats["matched_prefix_tokens"] == 8
    # First step for p-req-2 should only process the 2 unmatched suffix tokens ("ij")
    p2_steps = [entry for entry in seen_input_lengths if entry[0] == "p-req-2"]
    assert p2_steps[0] == ("p-req-2", False, 2)
    assert prefix_mgr.stats()["prefix_cache_hits"] == 1


def test_generation_engine_mid_generation_retry_and_checkpoint_resume():
    """Transient failures mid-generation trigger retry, and saved checkpoints enable resume."""
    retry_mgr = JobRetryManager(
        policy=RetryPolicy(max_retries=2, base_delay_seconds=0.0, checkpoint_interval_tokens=2)
    )
    attempts = {"count": 0}

    def flaky_forward(curr_input, request_id="", is_prefill=True):
        attempts["count"] += 1
        # Fail once on the 3rd forward call
        if attempts["count"] == 3:
            raise TimeoutError("Transient worker timeout")
        logits = np.zeros((1, 1, 60), dtype=np.float32)
        logits[0, 0, 7] = 9.0
        return logits

    engine = GenerationEngine(
        tokenizer=_DummyTokenizer(),
        pipeline_forward_fn=flaky_forward,
        job_retry_mgr=retry_mgr,
    )

    tokens = engine.generate("hello", max_new_tokens=4, temperature=0.0, request_id="retry-req-1")
    assert len(tokens) == 4
    assert engine.last_run_stats["retries_used"] == 1
    assert retry_mgr.get_job_state("retry-req-1") == "completed"
    assert retry_mgr.stats()["total_recoveries"] == 1

    # Now test resuming directly from a manual checkpoint at token 2
    retry_mgr.register_job("resume-req-2", prompt_tokens=5)
    retry_mgr.checkpoint("resume-req-2", token_position=2, generated_token_ids=[3, 4])
    retry_mgr.report_failure("resume-req-2", reason=RetryReason.WORKER_CRASH)  # puts job into "retrying" state
    call_counter = {"n": 0}

    def counting_forward(curr_input, request_id="", is_prefill=True):
        call_counter["n"] += 1
        logits = np.zeros((1, 1, 60), dtype=np.float32)
        logits[0, 0, 8] = 9.0
        return logits

    resume_engine = GenerationEngine(
        tokenizer=_DummyTokenizer(),
        pipeline_forward_fn=counting_forward,
        job_retry_mgr=retry_mgr,
    )
    resumed_tokens = resume_engine.generate("hello", max_new_tokens=5, temperature=0.0, request_id="resume-req-2")
    assert resumed_tokens == ["t3 ", "t4 ", "t8 ", "t8 ", "t8 "]
    assert call_counter["n"] == 3  # Only remaining 3 tokens executed forward pass


def test_generation_engine_dead_letters_exhausted_retries():
    """Exhausted retries move the job to dead-letter queue and raise the error."""
    retry_mgr = JobRetryManager(policy=RetryPolicy(max_retries=1, base_delay_seconds=0.0))

    def always_failing_forward(curr_input, request_id="", is_prefill=True):
        raise RuntimeError("Worker OOM / crash")

    engine = GenerationEngine(
        tokenizer=_DummyTokenizer(),
        pipeline_forward_fn=always_failing_forward,
        job_retry_mgr=retry_mgr,
    )

    with pytest.raises(RuntimeError, match="Worker OOM"):
        engine.generate("boom", max_new_tokens=3, request_id="dlq-req-1")

    assert retry_mgr.get_job_state("dlq-req-1") == "dead_lettered"
    assert len(retry_mgr.get_dead_letter_queue()) == 1


def test_api_innovation_routes_integration():
    """Verify REST endpoints for auth, prefix cache, and retry/dead-letter queues."""
    # Auth token + registration flow with require_auth enabled temporarily
    orig_require_auth = cluster.auth_manager.require_auth
    cluster.auth_manager.require_auth = True
    try:
        tok_res = create_join_token(JoinTokenRequest(ttl_seconds=600.0))
        token = tok_res["token"]
        ts = time.time()
        sig = cluster.auth_manager.compute_hmac("worker-auth-test", token, ts)

        reg_res = authenticated_worker_register(
            WorkerAuthRequest(
                worker_id="worker-auth-test",
                token=token,
                signature=sig,
                timestamp=ts,
                address="127.0.0.1:50099",
            )
        )
        assert reg_res["status"] == "authorized"

        # Replay with invalid sig fails with HTTP 403
        with pytest.raises(HTTPException) as exc_info:
            authenticated_worker_register(
                WorkerAuthRequest(
                    worker_id="worker-auth-bad",
                    token=token,
                    signature="bad",
                    timestamp=ts,
                )
            )
        assert exc_info.value.status_code == 403
    finally:
        cluster.auth_manager.require_auth = orig_require_auth

    assert get_auth_audit(limit=10)["total_count"] >= 1
    assert "active_tokens" in get_auth_stats()

    # Prefix cache stats & clear
    assert "prefix_cache_hits" in get_prefix_cache_stats()
    assert clear_prefix_cache()["status"] == "ok"

    # Retry stats & DLQ manual retry
    cluster.job_retry_mgr.register_job("api-dlq-job")
    cluster.job_retry_mgr.checkpoint("api-dlq-job", 3, [1, 2, 3])
    for _ in range(4):
        cluster.job_retry_mgr.report_failure("api-dlq-job")
    assert get_retry_stats()["dead_letter_queue_size"] >= 1
    dlq = get_dead_letter_queue(limit=10)
    assert any(item["request_id"] == "api-dlq-job" for item in dlq["dead_letter_queue"])

    retry_res = retry_dead_lettered_job("api-dlq-job")
    assert retry_res["status"] == "retrying"
    assert retry_res["resume_state"]["resume_from_token"] == 3


def test_cli_new_subcommands(monkeypatch, capsys):
    """CLI routes load-model, auth, cache, and retry commands to the expected endpoints."""
    calls = []

    def fake_http_request(endpoint, method="GET", data=None):
        calls.append((method, endpoint, data))
        return {
            "model_id": "distilgpt2",
            "precision": "int8",
            "memory_savings_percent": 75.0,
            "compression_ratio": 4.0,
            "partition_assignments": {"worker-1": [0, 1]},
        }

    monkeypatch.setattr(cli, "_http_request", fake_http_request)

    cli.main(["load-model", "--model-id", "distilgpt2", "--layers", "6", "--precision", "int8", "--activation-compression", "fp16"])
    cli.main(["auth", "create-token", "--ttl", "1800"])
    cli.main(["cache", "prefix-stats"])
    cli.main(["retry", "retry-job", "--request-id", "job-99"])

    assert calls[0] == (
        "POST",
        "/models/load",
        {"model_id": "distilgpt2", "total_layers": 6, "precision": "int8", "activation_compression": "fp16"},
    )
    assert calls[1] == ("POST", "/admin/auth/token", {"ttl_seconds": 1800.0})
    assert calls[2] == ("GET", "/cache/prefix/stats", None)
    assert calls[3] == ("POST", "/admin/retry/dead-letter/job-99/retry", {})

    captured = capsys.readouterr().out
    assert "75.0%" in captured
