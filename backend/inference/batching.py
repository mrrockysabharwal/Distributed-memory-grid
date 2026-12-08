"""
Continuous Batching (Iteration-Level Scheduling) Engine.
Enables dynamic admission of incoming requests and instantaneous retirement
of finished sequences at every token generation step.

Maintained by Member 3 (Inference Optimization Engineer).
"""
import time
import inspect
import logging
from typing import List, Dict, Callable, Optional, Any, Tuple
from backend.master.scheduler import RequestScheduler, GenerationRequest
from backend.inference.kv_cache import KVCacheManager

logger = logging.getLogger("DMG-ContinuousBatcher")


class ContinuousBatcher:
    """
    Manages iteration-level continuous batching for the inference engine.
    Instead of waiting for an entire static batch of sequences to complete,
    the continuous batcher admits new requests on-the-fly and releases resources
    (including KV cache) the exact moment any sequence reaches EOS or length limit.
    """
    
    def __init__(
        self,
        scheduler: RequestScheduler,
        kv_cache_mgr: KVCacheManager,
        max_batch_size: int = 8,
        eos_token_id: int = 50256,
    ):
        self.scheduler = scheduler
        self.kv_cache_mgr = kv_cache_mgr
        if max_batch_size <= 0:
            raise ValueError("max_batch_size must be positive")
        self.max_batch_size = max_batch_size
        self.eos_token_id = eos_token_id

        self.active_batch: List[GenerationRequest] = []
        self.total_tokens_generated: int = 0
        self.total_iterations: int = 0
        self._is_running: bool = False

    def admit_new_requests(self, available_slots: int) -> int:
        """Admit pending requests from the scheduler up to available slots."""
        if available_slots <= 0:
            return 0
        admitted = 0
        while len(self.active_batch) < self.max_batch_size and available_slots > 0:
            # Use the scheduler's locked public dequeue operation; inspecting its
            # heap directly races with concurrent request submissions.
            req = self.scheduler.next_request_sync()
            if req is None:
                break
            req.is_prefill = True
            self.active_batch.append(req)
            admitted += 1
            available_slots -= 1
        return admitted

    def cancel_request(self, request_id: str) -> bool:
        """Cancel queued or active work and release its KV cache immediately.

        Cancellation is applied between batching iterations. A request already
        inside a model forward pass is removed from the next iteration and is
        not sampled again.
        """
        req = self.scheduler.cancel_request_sync(request_id)
        if req is None:
            return False
        self.active_batch = [
            active for active in self.active_batch
            if active.request_id != request_id
        ]
        self.kv_cache_mgr.clear_request(request_id)
        return True

    def _prepare_step(self) -> Tuple[List[GenerationRequest], List[GenerationRequest], int, int]:
        """Retire old completions, admit queued work, and snapshot batch phases."""
        finished = self.prune_finished_requests()
        newly_admitted = self.admit_new_requests(
            self.max_batch_size - len(self.active_batch)
        )
        # A zero-token request is valid (for example, a caller asking only to
        # prefill), but it must never be sent through the model or emit a token.
        zero_length = [
            req for req in self.active_batch
            if req.max_new_tokens <= req.generated_tokens
        ]
        if zero_length:
            zero_ids = {id(req) for req in zero_length}
            self.active_batch = [req for req in self.active_batch if id(req) not in zero_ids]
            for req in zero_length:
                req.finished = True
                req.status = "completed"
                self.kv_cache_mgr.clear_request(req.request_id)
                self.scheduler.complete_request(req.request_id)
            finished.extend(zero_length)
        prefill_reqs = [req for req in self.active_batch if req.is_prefill]
        decode_reqs = [req for req in self.active_batch if not req.is_prefill]
        return prefill_reqs, decode_reqs, len(finished), newly_admitted

    def _process_outputs(
        self,
        outputs: Any,
        batch: List[GenerationRequest],
        prefill_reqs: List[GenerationRequest],
        decode_reqs: List[GenerationRequest],
        finished_count: int,
        admitted_count: int,
        step_start: float,
        sample_fn: Optional[Callable[[GenerationRequest, Any], Tuple[int, str]]],
    ) -> Dict[str, Any]:
        if isinstance(outputs, (list, tuple)) and len(outputs) != len(batch):
            raise ValueError(
                f"forward_fn returned {len(outputs)} outputs for {len(batch)} requests"
            )

        step_tokens_generated = 0
        active_request_ids = {id(active) for active in self.active_batch}
        for i, req in enumerate(batch):
            # Cancellation can happen while an async forward pass is in flight.
            # Keep the original batch/output alignment, but never sample or
            # mutate a request that has since been removed from the active set.
            if id(req) not in active_request_ids:
                continue
            output_for_req = outputs[i] if isinstance(outputs, (list, tuple)) else outputs
            if sample_fn is not None:
                token_id, token_str = sample_fn(req, output_for_req)
            else:
                token_id = 100 + self.total_tokens_generated
                token_str = f"tok_{req.generated_tokens} "

            # Match GenerationEngine: EOS terminates decoding and is not part
            # of the user-visible generated text.
            if token_id == self.eos_token_id:
                req.finished = True
                continue

            req.generated_tokens += 1
            step_tokens_generated += 1
            self.total_tokens_generated += 1
            req.output_tokens.append(token_str)
            if req.is_prefill:
                req.is_prefill = False

        return {
            "iteration": self.total_iterations,
            "active_count": len(self.active_batch),
            "prefill_count": len(prefill_reqs),
            "decode_count": len(decode_reqs),
            "tokens_generated": step_tokens_generated,
            "step_latency_ms": round((time.time() - step_start) * 1000, 2),
            "finished_count": finished_count,
            "admitted_count": admitted_count,
        }

    def prune_finished_requests(self) -> List[GenerationRequest]:
        """
        Identify requests that have reached max_new_tokens or hit EOS,
        clean up their KV cache, and notify the scheduler.
        """
        still_active: List[GenerationRequest] = []
        finished: List[GenerationRequest] = []

        for req in self.active_batch:
            if req.finished or req.generated_tokens >= req.max_new_tokens:
                req.status = "completed"
                req.finished = True
                self.kv_cache_mgr.clear_request(req.request_id)
                self.scheduler.complete_request(req.request_id)
                finished.append(req)
            else:
                still_active.append(req)

        self.active_batch = still_active
        return finished

    def step_sync(
        self,
        forward_fn: Callable[[List[GenerationRequest]], Any],
        sample_fn: Optional[Callable[[GenerationRequest, Any], Tuple[int, str]]] = None,
    ) -> Dict[str, Any]:
        """
        Execute one continuous batching iteration synchronously:
        1. Prune finished requests and free their KV cache.
        2. Dynamically admit new waiting requests from scheduler.
        3. Partition into prefill and decode groups.
        4. Execute model forward pass.
        5. Sample new tokens and append to sequences.
        """
        step_start = time.time()
        self.total_iterations += 1

        prefill_reqs, decode_reqs, finished_count, admitted_count = self._prepare_step()

        if not self.active_batch:
            return {
                "iteration": self.total_iterations,
                "active_count": 0,
                "prefill_count": 0,
                "decode_count": 0,
                "tokens_generated": 0,
                "step_latency_ms": round((time.time() - step_start) * 1000, 2),
                "finished_count": finished_count,
                "admitted_count": admitted_count,
            }

        batch = list(self.active_batch)
        step_outputs = forward_fn(batch)
        if inspect.isawaitable(step_outputs):
            raise TypeError("step_sync forward_fn returned an awaitable; use step()")
        return self._process_outputs(
            step_outputs, batch, prefill_reqs, decode_reqs, finished_count,
            admitted_count, step_start, sample_fn,
        )

    async def step(
        self,
        forward_fn: Callable[[List[GenerationRequest]], Any],
        sample_fn: Optional[Callable[[GenerationRequest, Any], Tuple[int, str]]] = None,
    ) -> Dict[str, Any]:
        """Execute one iteration, awaiting async model forwards when needed."""
        step_start = time.time()
        self.total_iterations += 1
        prefill_reqs, decode_reqs, finished_count, admitted_count = self._prepare_step()
        if not self.active_batch:
            return {
                "iteration": self.total_iterations,
                "active_count": 0,
                "prefill_count": 0,
                "decode_count": 0,
                "tokens_generated": 0,
                "step_latency_ms": round((time.time() - step_start) * 1000, 2),
                "finished_count": finished_count,
                "admitted_count": admitted_count,
            }
        batch = list(self.active_batch)
        outputs = forward_fn(batch)
        if inspect.isawaitable(outputs):
            outputs = await outputs
        return self._process_outputs(
            outputs, batch, prefill_reqs, decode_reqs, finished_count,
            admitted_count, step_start, sample_fn,
        )

    def stats(self) -> Dict[str, Any]:
        """Summary of batcher performance and resource usage."""
        return {
            "total_iterations": self.total_iterations,
            "total_tokens_generated": self.total_tokens_generated,
            "current_active_batch_size": len(self.active_batch),
            "max_batch_size": self.max_batch_size,
            "kv_cache_stats": self.kv_cache_mgr.current_usage_stats(),
        }
