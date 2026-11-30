"""
Inter-node tensor transport communicator.
Supports in-memory dispatch, TCP/HTTP payloads, and gRPC tensor transmission.
Maintained by Member 1 (Distributed Systems Lead) & Member 2 (AI / Model Engineer).
"""
import logging
import threading
from typing import Any, Optional, Dict
from backend.distributed.pipeline_parallel import (
    HAS_TORCH,
    torch,
    serialize_tensor,
    deserialize_tensor,
)

logger = logging.getLogger("DMG-Communicator")


class TensorCommunicator:
    """
    Communicator facilitating the transfer of serialized activation tensors
    between consecutive worker stages in the pipeline parallel grid.
    """
    def __init__(
        self,
        mode: str = "direct",
        *,
        worker_ranks: Optional[Dict[str, int]] = None,
        device: Optional[str] = None,
    ):
        self.mode = mode
        self.worker_ranks = dict(worker_ranks or {})
        self.device = device
        # In-process stage routing table: {stage_address: callback_or_executor}
        self._local_routes: Dict[str, Any] = {}
        self._peer_locks: Dict[int, threading.Lock] = {}

        if mode not in {"direct", "nccl"}:
            raise ValueError(f"Unsupported communicator mode: {mode}")
        if mode == "nccl":
            if not self.worker_ranks:
                raise ValueError("worker_ranks is required for NCCL mode")
            if not HAS_TORCH or not torch.cuda.is_available():
                raise RuntimeError("NCCL mode requires PyTorch with CUDA support")
            if not torch.distributed.is_available() or not torch.distributed.is_initialized():
                raise RuntimeError("Initialize torch.distributed before creating an NCCL communicator")
            if torch.distributed.get_backend() != "nccl":
                raise RuntimeError("NCCL mode requires an initialized NCCL process group")

    def _rank(self, worker_address: str) -> int:
        peer = self.worker_ranks.get(worker_address)
        if peer is None:
            raise KeyError(f"No NCCL rank configured for {worker_address}")
        return peer

    def _device(self):
        return torch.device(self.device or f"cuda:{torch.cuda.current_device()}")

    def _peer_lock(self, peer: int) -> threading.Lock:
        # Protect each metadata + payload + response exchange as one frame so
        # concurrent requests cannot pair tensors with another request's header.
        return self._peer_locks.setdefault(peer, threading.Lock())

    @staticmethod
    def _tensor_metadata(tensor: Any):
        if not isinstance(tensor, torch.Tensor):
            raise TypeError("NCCL transport accepts only PyTorch tensors")
        return tuple(tensor.shape), str(tensor.dtype).replace("torch.", "")

    def _send_tensor(self, tensor: Any, peer: int) -> None:
        shape, dtype_name = self._tensor_metadata(tensor)
        payload = tensor.detach().contiguous()
        if not payload.is_cuda:
            payload = payload.to(self._device())
        torch.distributed.send_object_list([shape, dtype_name], dst=peer, device=self._device())
        torch.distributed.send(payload, dst=peer)

    def _receive_tensor(self, peer: int) -> Any:
        metadata = [None, None]
        torch.distributed.recv_object_list(metadata, src=peer, device=self._device())
        shape, dtype_name = metadata
        dtype = getattr(torch, dtype_name, None)
        if not isinstance(dtype, torch.dtype):
            raise RuntimeError(f"Unsupported NCCL tensor dtype: {dtype_name}")
        payload = torch.empty(shape, dtype=dtype, device=self._device())
        torch.distributed.recv(payload, src=peer)
        return payload

    def _send_nccl(self, target_worker_address: str, tensor: Any, request_id: str,
                   is_prefill: bool, attention_mask: Any = None) -> Any:
        """Send an activation, wait for the peer partition, and receive its output."""
        if not isinstance(tensor, torch.Tensor):
            raise TypeError("NCCL transport accepts only PyTorch tensors")
        peer = self._rank(target_worker_address)
        with self._peer_lock(peer):
            torch.distributed.send_object_list(
                [request_id, bool(is_prefill), attention_mask is not None],
                dst=peer, device=self._device(),
            )
            self._send_tensor(tensor, peer)
            if attention_mask is not None:
                self._send_tensor(attention_mask, peer)
            response = [None, None]
            torch.distributed.recv_object_list(response, src=peer, device=self._device())
            if response[0] != "ok":
                raise RuntimeError(f"Remote partition failed: {response[1]}")
            return self._receive_tensor(peer)

    def serve_once(self, worker_address: str, handler: Any) -> None:
        """Receive one request, execute a worker handler, and return its tensor."""
        if self.mode != "nccl":
            raise RuntimeError("serve_once is only available in NCCL mode")
        local_rank = self._rank(worker_address)
        upstream = [(rank, address) for address, rank in self.worker_ranks.items()
                    if rank < local_rank]
        if not upstream:
            raise RuntimeError("The first pipeline rank has no upstream activation source")
        peer, _ = max(upstream)
        metadata = [None, None, None]
        torch.distributed.recv_object_list(metadata, src=peer, device=self._device())
        request_id, is_prefill, has_mask = metadata
        activation = self._receive_tensor(peer)
        attention_mask = self._receive_tensor(peer) if has_mask else None
        try:
            result = handler(activation, request_id=request_id, is_prefill=is_prefill,
                             attention_mask=attention_mask)
            torch.distributed.send_object_list(["ok", ""], dst=peer, device=self._device())
            self._send_tensor(result, peer)
        except Exception as exc:
            torch.distributed.send_object_list(["error", str(exc)], dst=peer, device=self._device())

    def serve_forever(self, worker_address: str, handler: Any) -> None:
        """Continuously serve upstream activation requests."""
        while True:
            self.serve_once(worker_address, handler)

    def register_local_route(self, address: str, target_fn: Any):
        """Register an in-process worker stage endpoint."""
        self._local_routes[address] = target_fn

    def send_activation_sync(self, target_worker_address: str, tensor: Any,
                             request_id: str = "", is_prefill: bool = True,
                             attention_mask: Any = None) -> Any:
        if self.mode == "nccl" and target_worker_address not in self._local_routes:
            return self._send_nccl(target_worker_address, tensor, request_id,
                                   is_prefill, attention_mask)
        target = self._local_routes.get(target_worker_address)
        if target is not None:
            if hasattr(target, "forward"):
                return target.forward(tensor, request_id=request_id,
                                      is_prefill=is_prefill, attention_mask=attention_mask)
            return target(tensor)
        raw_bytes, _, _ = serialize_tensor(tensor)
        return deserialize_tensor(raw_bytes)

    async def send_activation(
        self,
        target_worker_address: str,
        tensor: Any,
        request_id: str = "",
        is_prefill: bool = True,
    ) -> Any:
        """
        Send activation tensor to downstream worker node and return output activation.
        """
        logger.debug(
            f"Communicator [{self.mode}]: Dispatching activation for {request_id} to {target_worker_address}"
        )

        return self.send_activation_sync(target_worker_address, tensor, request_id,
                                         is_prefill)
