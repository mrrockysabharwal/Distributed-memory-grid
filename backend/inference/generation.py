"""
Autoregressive token generation, KV-cache-aware decoding, advanced sampling, and streaming.
Maintained by Member 2 (AI / Model Engineer) & Member 3 (Inference Optimization Engineer).
"""
import time
import math
import uuid
import inspect
import asyncio
from typing import AsyncGenerator, Optional, List, Tuple, Any, Dict

try:
    import torch
    HAS_TORCH = True
except ImportError:
    torch = None
    HAS_TORCH = False

try:
    import numpy as np
    HAS_NUMPY = True
except ImportError:
    np = None
    HAS_NUMPY = False

from backend.inference.kv_cache import KVCacheManager
from backend.inference.prefix_cache import PrefixCacheManager
from backend.inference.job_retry import JobRetryManager, RetryReason
from backend.monitoring.metrics import RequestBenchmark


class TokenSampler:
    """
    Advanced token sampling engine supporting Greedy, Temperature, Top-K,
    Top-P (Nucleus), and Repetition Penalty. Works with both PyTorch tensors and NumPy arrays.
    """
    @staticmethod
    def apply_repetition_penalty(
        logits: Any,
        generated_token_ids: List[int],
        penalty: float = 1.1,
    ) -> Any:
        """Penalize logits of already generated tokens to prevent repetition loops."""
        if penalty == 1.0 or not generated_token_ids:
            return logits

        if HAS_TORCH and isinstance(logits, torch.Tensor):
            last_logits = logits.view(-1, logits.size(-1))[-1, :]
            for token_id in set(generated_token_ids):
                if token_id < last_logits.shape[-1]:
                    if last_logits[token_id] < 0:
                        last_logits[token_id] = last_logits[token_id] * penalty
                    else:
                        last_logits[token_id] = last_logits[token_id] / penalty
            return logits
        elif HAS_NUMPY and isinstance(logits, np.ndarray):
            reshaped = logits.reshape(-1, logits.shape[-1])
            last_logits = reshaped[-1, :]
            for token_id in set(generated_token_ids):
                if token_id < last_logits.shape[-1]:
                    if last_logits[token_id] < 0:
                        last_logits[token_id] = last_logits[token_id] * penalty
                    else:
                        last_logits[token_id] = last_logits[token_id] / penalty
            return logits
        return logits

    @staticmethod
    def top_k_top_p_filtering(
        logits: Any,
        top_k: int = 0,
        top_p: float = 1.0,
        filter_value: float = -float("Inf"),
    ) -> Any:
        """Filter distribution using top-k and/or top-p (nucleus) thresholding."""
        if HAS_TORCH and isinstance(logits, torch.Tensor):
            last_logits = logits.view(-1, logits.size(-1))[-1, :].clone()
            if top_k > 0:
                indices_to_remove = last_logits < torch.topk(last_logits, min(top_k, last_logits.size(-1)))[0][..., -1, None]
                last_logits[indices_to_remove] = filter_value

            if 0.0 < top_p < 1.0:
                sorted_logits, sorted_indices = torch.sort(last_logits, descending=True)
                cumulative_probs = torch.cumsum(torch.softmax(sorted_logits, dim=-1), dim=-1)

                # Shift indices right to keep first token above threshold
                sorted_indices_to_remove = cumulative_probs > top_p
                sorted_indices_to_remove[..., 1:] = sorted_indices_to_remove[..., :-1].clone()
                sorted_indices_to_remove[..., 0] = 0

                indices_to_remove = sorted_indices[sorted_indices_to_remove]
                last_logits[indices_to_remove] = filter_value
            return last_logits
        elif HAS_NUMPY and isinstance(logits, np.ndarray):
            last_logits = np.copy(logits.reshape(-1, logits.shape[-1])[-1, :])
            vocab_size = last_logits.shape[-1]
            if top_k > 0 and top_k < vocab_size:
                top_k_idx = np.argpartition(last_logits, -top_k)[-top_k:]
                min_top_k = np.min(last_logits[top_k_idx])
                last_logits[last_logits < min_top_k] = filter_value

            if 0.0 < top_p < 1.0:
                sorted_idx = np.argsort(last_logits)[::-1]
                sorted_logits = last_logits[sorted_idx]
                exp_logits = np.exp(sorted_logits - np.max(sorted_logits))
                probs = exp_logits / np.sum(exp_logits)
                cum_probs = np.cumsum(probs)
                remove_idx = cum_probs > top_p
                remove_idx[1:] = remove_idx[:-1].copy()
                remove_idx[0] = False
                last_logits[sorted_idx[remove_idx]] = filter_value
            return last_logits
        return logits

    @classmethod
    def sample(
        cls,
        logits: Any,
        temperature: float = 0.7,
        top_k: int = 50,
        top_p: float = 0.9,
        repetition_penalty: float = 1.0,
        generated_token_ids: Optional[List[int]] = None,
    ) -> int:
        """Sample next token index from model output logits."""
        # Repetition penalty
        if repetition_penalty != 1.0 and generated_token_ids:
            logits = cls.apply_repetition_penalty(logits, generated_token_ids, repetition_penalty)

        # Greedy decoding
        if temperature <= 0.0:
            if HAS_TORCH and isinstance(logits, torch.Tensor):
                return int(torch.argmax(logits[-1, :]).item())
            elif HAS_NUMPY and isinstance(logits, np.ndarray):
                return int(np.argmax(logits[-1, :]))
            elif isinstance(logits, (list, tuple)):
                flat = logits[-1] if isinstance(logits[-1], (list, tuple)) else logits
                return int(flat.index(max(flat)))
            return 0

        # Filter top-k and top-p
        filtered_logits = cls.top_k_top_p_filtering(logits, top_k=top_k, top_p=top_p)

        # Scale by temperature and sample
        if HAS_TORCH and isinstance(filtered_logits, torch.Tensor):
            scaled = filtered_logits / temperature
            probs = torch.softmax(scaled, dim=-1)
            # Guard against NaN/zero sum
            if torch.isnan(probs).any() or probs.sum() == 0:
                return int(torch.argmax(filtered_logits).item())
            next_token = torch.multinomial(probs, num_samples=1)
            return int(next_token.item())
        elif HAS_NUMPY and isinstance(filtered_logits, np.ndarray):
            scaled = filtered_logits / temperature
            shifted = scaled - np.max(scaled)
            exp_probs = np.exp(shifted)
            prob_sum = np.sum(exp_probs)
            if np.isnan(prob_sum) or prob_sum == 0:
                return int(np.argmax(filtered_logits))
            probs = exp_probs / prob_sum
            return int(np.random.choice(len(probs), p=probs))

        return 0


class GenerationEngine:
    """
    Autoregressive generation loop with KV-cache integration, prefix cache reuse,
    mid-generation checkpoint/retry recovery, TTFT tracking, and streaming token yields.
    """
    def __init__(
        self,
        tokenizer: Any,
        pipeline_forward_fn: Any,
        kv_cache_mgr: Optional[KVCacheManager] = None,
        prefix_cache_mgr: Optional[PrefixCacheManager] = None,
        job_retry_mgr: Optional[JobRetryManager] = None,
    ):
        self.tokenizer = tokenizer
        self.pipeline_forward_fn = pipeline_forward_fn
        self.kv_cache_mgr = kv_cache_mgr or KVCacheManager()
        self.prefix_cache_mgr = prefix_cache_mgr
        self.job_retry_mgr = job_retry_mgr
        self.last_run_stats: Dict[str, Any] = {}

    def _encode_prompt(self, prompt: str) -> Any:
        """Encode text prompt into token IDs preserving backend tensor type."""
        if hasattr(self.tokenizer, "encode"):
            return self.tokenizer.encode(prompt, return_tensors="pt" if HAS_TORCH else None)
        return [1, 2, 3]

    def _decode_token(self, token_id: int) -> str:
        """Decode a single token ID into string form."""
        if hasattr(self.tokenizer, "decode"):
            return self.tokenizer.decode([token_id])
        return f"tok_{token_id} "

    @staticmethod
    def _make_single_token_input(reference_input: Any, token_id: int) -> Any:
        """Create single-token decode input matching the container type of reference_input."""
        if HAS_TORCH and isinstance(reference_input, torch.Tensor):
            return torch.tensor([[token_id]], device=reference_input.device)
        if HAS_NUMPY and isinstance(reference_input, np.ndarray):
            return np.array([[token_id]])
        return [token_id]

    @staticmethod
    def _slice_from_offset(input_ids: Any, offset: int) -> Any:
        """Slice prompt token IDs starting from offset, always retaining >= 1 token."""
        if offset <= 0:
            return input_ids
        if HAS_TORCH and isinstance(input_ids, torch.Tensor):
            seq_len = input_ids.shape[-1]
            start = min(offset, max(0, seq_len - 1))
            return input_ids[..., start:]
        if HAS_NUMPY and isinstance(input_ids, np.ndarray):
            seq_len = input_ids.shape[-1]
            start = min(offset, max(0, seq_len - 1))
            return input_ids[..., start:]
        if isinstance(input_ids, list):
            if input_ids and isinstance(input_ids[0], list):
                seq_len = len(input_ids[0])
                start = min(offset, max(0, seq_len - 1))
                return [row[start:] for row in input_ids]
            start = min(offset, max(0, len(input_ids) - 1))
            return input_ids[start:]
        return input_ids

    @staticmethod
    def _classify_failure(exc: Exception) -> RetryReason:
        """Map runtime exceptions to structured RetryReason categories."""
        msg = str(exc).lower()
        if isinstance(exc, MemoryError) or "oom" in msg or "out of memory" in msg:
            return RetryReason.OOM_ERROR
        if isinstance(exc, TimeoutError) or "timeout" in msg:
            return RetryReason.TIMEOUT
        if isinstance(exc, (ConnectionError, OSError)) or "network" in msg or "connection" in msg:
            return RetryReason.NETWORK_ERROR
        return RetryReason.WORKER_CRASH

    def _prepare_execution(self, req_id: str, prompt: str) -> Tuple[Any, int, int, Any, List[int], bool]:
        """Prepare initial input tensors, prefix cache lookup, and retry/resume state."""
        input_ids = self._encode_prompt(prompt)
        prompt_len = input_ids.shape[-1] if hasattr(input_ids, "shape") else len(input_ids)

        matched_len = 0
        prefix_hit = False
        generated_ids: List[int] = []
        resumed_from = 0

        if self.job_retry_mgr is not None:
            if self.job_retry_mgr.get_job_state(req_id) == "retrying":
                resume = self.job_retry_mgr.get_resume_state(req_id)
                if resume["has_checkpoint"]:
                    generated_ids = list(resume["generated_so_far"])
                    resumed_from = resume["resume_from_token"]
            else:
                self.job_retry_mgr.register_job(req_id, prompt_tokens=prompt_len)

        if generated_ids:
            curr_input = self._make_single_token_input(input_ids, generated_ids[-1])
        else:
            curr_input = input_ids
            if self.prefix_cache_mgr is not None:
                match = self.prefix_cache_mgr.match_prefix(input_ids)
                if match.get("cache_hit"):
                    prefix_hit = True
                    matched_len = match["matched_length"]
                    self.prefix_cache_mgr.populate_kv_cache(req_id, match)
                    curr_input = self._slice_from_offset(input_ids, matched_len)

        return input_ids, prompt_len, matched_len, curr_input, generated_ids, prefix_hit

    def _maybe_store_prefix(self, req_id: str, input_ids: Any, already_exact_hit: bool) -> None:
        """Persist KV cache states produced during prefill for future prefix hits."""
        if self.prefix_cache_mgr is None or already_exact_hit:
            return
        snapshot = self.kv_cache_mgr.export_request_cache(req_id)
        if snapshot:
            self.prefix_cache_mgr.store_prefix(input_ids, snapshot)

    def _maybe_checkpoint(self, req_id: str, generated_ids: List[int], prompt_len: int) -> None:
        """Save generation checkpoint at configured token intervals."""
        if self.job_retry_mgr is None:
            return
        pos = len(generated_ids)
        if self.job_retry_mgr.should_checkpoint(req_id, pos):
            cached = self.kv_cache_mgr.export_request_cache(req_id)
            layers = sorted(cached.keys()) if cached else None
            self.job_retry_mgr.checkpoint(
                request_id=req_id,
                token_position=pos,
                generated_token_ids=generated_ids,
                kv_cache_layers=layers,
                prompt_tokens=prompt_len,
            )

    def _forward_accepts_request_args(self) -> bool:
        fn = self.pipeline_forward_fn
        return hasattr(fn, "__code__") and "is_prefill" in fn.__code__.co_varnames

    async def _call_forward_async(self, curr_input: Any, req_id: str, is_prefill: bool) -> Any:
        if self._forward_accepts_request_args():
            return await self.pipeline_forward_fn(curr_input, request_id=req_id, is_prefill=is_prefill)
        return await self.pipeline_forward_fn(curr_input)

    def _call_forward_sync(self, curr_input: Any, req_id: str, is_prefill: bool) -> Any:
        if inspect.iscoroutinefunction(self.pipeline_forward_fn):
            loop = asyncio.new_event_loop()
            try:
                return loop.run_until_complete(self._call_forward_async(curr_input, req_id, is_prefill))
            finally:
                loop.close()
        if self._forward_accepts_request_args():
            return self.pipeline_forward_fn(curr_input, request_id=req_id, is_prefill=is_prefill)
        return self.pipeline_forward_fn(curr_input)

    async def stream_generate(
        self,
        prompt: str,
        max_new_tokens: int = 50,
        temperature: float = 0.7,
        top_k: int = 50,
        top_p: float = 0.9,
        repetition_penalty: float = 1.0,
        request_id: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """
        Stream generated tokens with KV-cache optimization, prefix reuse,
        checkpointed mid-generation retry, and TTFT measurement.
        """
        req_id = request_id or str(uuid.uuid4())
        benchmark = RequestBenchmark(request_id=req_id)

        input_ids, prompt_len, matched_len, curr_input, generated_ids, prefix_hit = (
            self._prepare_execution(req_id, prompt)
        )
        benchmark.prompt_tokens = prompt_len
        resumed_from = len(generated_ids)
        retries_used = 0
        exact_hit = prefix_hit and matched_len >= prompt_len

        self.last_run_stats = {
            "request_id": req_id,
            "prefix_cache_hit": prefix_hit,
            "matched_prefix_tokens": matched_len,
            "resumed_from_token": resumed_from,
            "retries_used": 0,
        }

        try:
            for step in range(resumed_from, max_new_tokens):
                is_prefill = (step == 0 and not prefix_hit)

                while True:
                    try:
                        logits = await self._call_forward_async(curr_input, req_id, is_prefill)
                        break
                    except Exception as exc:
                        if self.job_retry_mgr is None:
                            raise
                        decision = self.job_retry_mgr.report_failure(
                            req_id,
                            reason=self._classify_failure(exc),
                            error_message=str(exc),
                        )
                        if not decision["should_retry"]:
                            raise
                        retries_used += 1
                        self.last_run_stats["retries_used"] = retries_used
                        if decision["delay_seconds"] > 0:
                            await asyncio.sleep(decision["delay_seconds"])

                if step == 0:
                    self._maybe_store_prefix(req_id, input_ids, exact_hit)

                next_token = TokenSampler.sample(
                    logits,
                    temperature=temperature,
                    top_k=top_k,
                    top_p=top_p,
                    repetition_penalty=repetition_penalty,
                    generated_token_ids=generated_ids,
                )

                eos_id = getattr(self.tokenizer, "eos_token_id", None)
                if eos_id is not None and next_token == eos_id:
                    break

                generated_ids.append(next_token)
                self._maybe_checkpoint(req_id, generated_ids, prompt_len)

                if step == resumed_from:
                    benchmark.mark_first_token()

                yield self._decode_token(next_token)
                curr_input = self._make_single_token_input(input_ids, next_token)

            if self.job_retry_mgr is not None:
                self.job_retry_mgr.mark_completed(req_id)

        finally:
            benchmark.mark_end(len(generated_ids))
            self.kv_cache_mgr.clear_request(req_id)

    def generate(
        self,
        prompt: str,
        max_new_tokens: int = 50,
        temperature: float = 0.7,
        top_k: int = 50,
        top_p: float = 0.9,
        repetition_penalty: float = 1.0,
        request_id: Optional[str] = None,
    ) -> List[str]:
        """
        Synchronous token generation with prefix cache reuse and checkpointed retry.
        """
        req_id = request_id or str(uuid.uuid4())
        benchmark = RequestBenchmark(request_id=req_id)

        input_ids, prompt_len, matched_len, curr_input, generated_ids, prefix_hit = (
            self._prepare_execution(req_id, prompt)
        )
        benchmark.prompt_tokens = prompt_len
        resumed_from = len(generated_ids)
        retries_used = 0
        exact_hit = prefix_hit and matched_len >= prompt_len

        self.last_run_stats = {
            "request_id": req_id,
            "prefix_cache_hit": prefix_hit,
            "matched_prefix_tokens": matched_len,
            "resumed_from_token": resumed_from,
            "retries_used": 0,
        }
        tokens_out: List[str] = [self._decode_token(tid) for tid in generated_ids]

        try:
            for step in range(resumed_from, max_new_tokens):
                is_prefill = (step == 0 and not prefix_hit)

                while True:
                    try:
                        logits = self._call_forward_sync(curr_input, req_id, is_prefill)
                        break
                    except Exception as exc:
                        if self.job_retry_mgr is None:
                            raise
                        decision = self.job_retry_mgr.report_failure(
                            req_id,
                            reason=self._classify_failure(exc),
                            error_message=str(exc),
                        )
                        if not decision["should_retry"]:
                            raise
                        retries_used += 1
                        self.last_run_stats["retries_used"] = retries_used
                        if decision["delay_seconds"] > 0:
                            time.sleep(decision["delay_seconds"])

                if step == 0:
                    self._maybe_store_prefix(req_id, input_ids, exact_hit)

                next_token = TokenSampler.sample(
                    logits,
                    temperature=temperature,
                    top_k=top_k,
                    top_p=top_p,
                    repetition_penalty=repetition_penalty,
                    generated_token_ids=generated_ids,
                )

                eos_id = getattr(self.tokenizer, "eos_token_id", None)
                if eos_id is not None and next_token == eos_id:
                    break

                generated_ids.append(next_token)
                self._maybe_checkpoint(req_id, generated_ids, prompt_len)

                if step == resumed_from:
                    benchmark.mark_first_token()

                tokens_out.append(self._decode_token(next_token))
                curr_input = self._make_single_token_input(input_ids, next_token)

            if self.job_retry_mgr is not None:
                self.job_retry_mgr.mark_completed(req_id)

            return tokens_out
        finally:
            benchmark.mark_end(len(generated_ids))
            self.kv_cache_mgr.clear_request(req_id)
