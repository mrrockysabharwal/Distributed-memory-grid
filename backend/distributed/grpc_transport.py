"""
Real gRPC Control Plane & Data Plane Transport for Distributed Memory Grid.
Implements the ClusterCoordinator and WorkerExecutor services defined in
proto/cluster.proto using grpcio, length-prefixed binary tensor envelopes,
network fault injection, and clean client/server abstractions.

Services (matching proto/cluster.proto):
- cluster.ClusterCoordinator: RegisterWorker, Heartbeat, LoadPartition
- cluster.WorkerExecutor: ExecutePartition, ClearCache

Maintained by Member 1 (Distributed Systems Lead).
"""
import json
import struct
import time
import random
import threading
import logging
from concurrent import futures
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Tuple

import grpc

from backend.distributed.pipeline_parallel import (
    serialize_tensor,
    deserialize_tensor,
)

logger = logging.getLogger("DMG-gRPC")

_HEADER_STRUCT = struct.Struct(">I")


# ---------------------------------------------------------------------------
# Binary Envelope Codec (JSON header + raw tensor bytes, zero base64 bloat)
# ---------------------------------------------------------------------------

def encode_message(metadata: Dict[str, Any], payload: bytes = b"") -> bytes:
    """Encode metadata dict + optional raw binary payload into a framed byte buffer."""
    header = json.dumps(metadata, separators=(",", ":")).encode("utf-8")
    return _HEADER_STRUCT.pack(len(header)) + header + (payload or b"")


def decode_message(raw: bytes) -> Tuple[Dict[str, Any], bytes]:
    """Decode framed byte buffer back into (metadata dict, raw binary payload)."""
    if len(raw) < _HEADER_STRUCT.size:
        raise ValueError("Corrupted gRPC envelope: shorter than 4-byte header length")
    (header_len,) = _HEADER_STRUCT.unpack_from(raw, 0)
    header_end = _HEADER_STRUCT.size + header_len
    if len(raw) < header_end:
        raise ValueError("Corrupted gRPC envelope: truncated metadata header")
    metadata = json.loads(raw[_HEADER_STRUCT.size:header_end].decode("utf-8"))
    payload = raw[header_end:]
    return metadata, payload


# ---------------------------------------------------------------------------
# Transport Exceptions & Network Fault Injection
# ---------------------------------------------------------------------------

class GrpcTransportError(RuntimeError):
    """Raised when a gRPC call fails due to network fault or remote error."""

    def __init__(self, status_code: grpc.StatusCode, detail: str):
        self.status_code = status_code
        self.detail = detail
        super().__init__(f"gRPC {status_code.name}: {detail}")


@dataclass
class FaultRule:
    """Fault-injection rule targeting a specific peer address or '*' wildcard."""
    latency_ms: float = 0.0
    drop_rate: float = 0.0  # 0.0 to 1.0
    fail_next_n: int = 0  # Deterministic failure count before succeeding
    always_fail: bool = False
    status_code: grpc.StatusCode = grpc.StatusCode.UNAVAILABLE
    error_message: str = "Injected network fault"
    method_filter: Optional[str] = None  # e.g. "/cluster.WorkerExecutor/ExecutePartition"


class NetworkFaultInjector:
    """
    Deterministic & probabilistic fault injector for gRPC RPC calls.
    Supports latency spikes, packet/RPC drops, node partitions, and recovery.
    """

    def __init__(self, seed: Optional[int] = None):
        self._rules: Dict[str, FaultRule] = {}
        self._rng = random.Random(seed)
        self._lock = threading.Lock()
        self._stats = {
            "total_calls": 0,
            "injected_failures": 0,
            "injected_delays": 0,
            "total_delay_ms": 0.0,
        }

    def add_rule(self, target: str, rule: FaultRule) -> None:
        """Install or replace a fault rule for a target address ('*' for all)."""
        with self._lock:
            self._rules[target] = rule

    def clear_rule(self, target: str) -> None:
        """Remove fault injection rule for target (simulates network recovery)."""
        with self._lock:
            self._rules.pop(target, None)

    def clear_all(self) -> None:
        with self._lock:
            self._rules.clear()

    def maybe_inject(self, target: str, method: str) -> None:
        """Apply latency or raise GrpcTransportError if a matching fault triggers."""
        delay_ms = 0.0
        fail_code: Optional[grpc.StatusCode] = None
        fail_msg = ""

        with self._lock:
            self._stats["total_calls"] += 1
            rule = self._rules.get(target) or self._rules.get("*")
            if rule is None:
                return
            if rule.method_filter and rule.method_filter != method:
                return

            if rule.latency_ms > 0:
                delay_ms = rule.latency_ms
                self._stats["injected_delays"] += 1
                self._stats["total_delay_ms"] += delay_ms

            if rule.always_fail:
                fail_code = rule.status_code
                fail_msg = rule.error_message
            elif rule.fail_next_n > 0:
                rule.fail_next_n -= 1
                fail_code = rule.status_code
                fail_msg = rule.error_message
            elif rule.drop_rate > 0.0 and self._rng.random() < rule.drop_rate:
                fail_code = rule.status_code
                fail_msg = rule.error_message

            if fail_code is not None:
                self._stats["injected_failures"] += 1

        if delay_ms > 0:
            time.sleep(delay_ms / 1000.0)

        if fail_code is not None:
            raise GrpcTransportError(fail_code, fail_msg)

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            return dict(self._stats)


# ---------------------------------------------------------------------------
# Generic gRPC Handler & In-Process Dispatcher Helpers
# ---------------------------------------------------------------------------

def _bytes_identity(raw: bytes) -> bytes:
    return raw


class ServiceRegistryHandler:
    """
    Manages unary-unary RPC handlers matching proto/cluster.proto paths,
    usable both inside a real grpc.Server and via direct in-process dispatch.
    """

    def __init__(self, service_name: str, handlers: Dict[str, Callable[[bytes, Any], bytes]]):
        self.service_name = service_name
        self.handlers = handlers

    def as_generic_handler(self) -> grpc.GenericRpcHandler:
        rpc_handlers = {
            method: grpc.unary_unary_rpc_method_handler(
                fn,
                request_deserializer=_bytes_identity,
                response_serializer=_bytes_identity,
            )
            for method, fn in self.handlers.items()
        }
        return grpc.method_handlers_generic_handler(self.service_name, rpc_handlers)

    def dispatch_local(self, method_name: str, request_bytes: bytes) -> bytes:
        fn = self.handlers.get(method_name)
        if fn is None:
            raise GrpcTransportError(
                grpc.StatusCode.UNIMPLEMENTED,
                f"Method {self.service_name}/{method_name} not implemented",
            )
        return fn(request_bytes, None)


class InProcessGrpcRouter:
    """
    Lightweight in-process router mapping 'host:port' -> ServiceRegistryHandler
    for deterministic unit tests and sandboxed runs where TCP loopback is blocked.
    """

    def __init__(self):
        self._services: Dict[str, Dict[str, ServiceRegistryHandler]] = {}
        self._lock = threading.Lock()

    def register(self, address: str, handler: ServiceRegistryHandler) -> None:
        with self._lock:
            self._services.setdefault(address, {})[handler.service_name] = handler

    def unregister(self, address: str) -> None:
        with self._lock:
            self._services.pop(address, None)

    def invoke(self, address: str, full_method: str, request_bytes: bytes) -> bytes:
        parts = full_method.lstrip("/").split("/", 1)
        if len(parts) != 2:
            raise GrpcTransportError(grpc.StatusCode.INVALID_ARGUMENT, f"Invalid RPC path: {full_method}")
        service_name, method_name = parts
        with self._lock:
            addr_services = self._services.get(address)
        if not addr_services or service_name not in addr_services:
            raise GrpcTransportError(
                grpc.StatusCode.UNAVAILABLE,
                f"No registered gRPC endpoint at {address} for {service_name}",
            )
        return addr_services[service_name].dispatch_local(method_name, request_bytes)


# ---------------------------------------------------------------------------
# Master Coordinator gRPC Servicer, Server & Client
# ---------------------------------------------------------------------------

class MasterCoordinatorServicer:
    """gRPC handler adapter for cluster.ClusterCoordinator backed by MasterController."""

    SERVICE_NAME = "cluster.ClusterCoordinator"

    def __init__(self, master_controller: Any):
        self.master = master_controller
        self.handler = ServiceRegistryHandler(
            self.SERVICE_NAME,
            {
                "RegisterWorker": self._register_worker,
                "Heartbeat": self._heartbeat,
                "LoadPartition": self._load_partition,
            },
        )

    def _register_worker(self, raw_req: bytes, context: Any) -> bytes:
        meta, _ = decode_message(raw_req)
        res = self.master.register_worker(
            worker_id=meta["worker_id"],
            address=meta["address"],
            device_type=meta.get("device_type", "cpu"),
            total_memory=int(meta.get("total_memory_bytes", 8589934592)),
            available_memory=int(meta.get("available_memory_bytes", 6442450944)),
            auth_token=meta.get("auth_token"),
            auth_signature=meta.get("auth_signature"),
            auth_timestamp=meta.get("auth_timestamp"),
        )
        return encode_message(res)

    def _heartbeat(self, raw_req: bytes, context: Any) -> bytes:
        meta, _ = decode_message(raw_req)
        res = self.master.record_heartbeat(
            worker_id=meta["worker_id"],
            available_memory=int(meta.get("available_memory_bytes", 0)),
            cpu_util=float(meta.get("cpu_utilization", 0.0)),
            gpu_util=float(meta.get("gpu_utilization", 0.0)),
            active_reqs=int(meta.get("active_requests_count", 0)),
        )
        return encode_message(res)

    def _load_partition(self, raw_req: bytes, context: Any) -> bytes:
        meta, _ = decode_message(raw_req)
        total_layers = int(meta.get("total_layers", self.master.total_model_layers))
        self.master.total_model_layers = total_layers
        assignments = self.master.rebalance_partitions()
        return encode_message({
            "success": bool(assignments),
            "model_id": meta.get("model_id", "distilgpt2"),
            "assignments": {k: list(v) for k, v in assignments.items()},
            "error_message": "" if assignments else "No active workers available",
        })


class MasterGrpcServer:
    """Runs a real grpc.Server exposing ClusterCoordinator RPCs."""

    def __init__(
        self,
        master_controller: Any,
        host: str = "127.0.0.1",
        port: int = 0,
        max_workers: int = 8,
        local_router: Optional[InProcessGrpcRouter] = None,
    ):
        self.master = master_controller
        self.host = host
        self.requested_port = port
        self.bound_port: int = 0
        self.servicer = MasterCoordinatorServicer(master_controller)
        self._server = grpc.server(futures.ThreadPoolExecutor(max_workers=max_workers))
        self._server.add_generic_rpc_handlers([self.servicer.handler.as_generic_handler()])
        self._local_router = local_router
        self._started = False

    @property
    def address(self) -> str:
        return f"{self.host}:{self.bound_port}"

    def start(self) -> int:
        if self._started:
            return self.bound_port
        self.bound_port = self._server.add_insecure_port(f"{self.host}:{self.requested_port}")
        if self.bound_port <= 0:
            raise RuntimeError(f"Failed to bind MasterGrpcServer on {self.host}:{self.requested_port}")
        self._server.start()
        self._started = True
        if self._local_router is not None:
            self._local_router.register(self.address, self.servicer.handler)
        logger.info(f"MasterGrpcServer listening on {self.address}")
        return self.bound_port

    def stop(self, grace: float = 0.2) -> None:
        if self._local_router is not None and self.bound_port:
            self._local_router.unregister(self.address)
        if self._started:
            self._server.stop(grace=grace).wait(timeout=max(0.5, grace + 0.5))
            self._started = False
            logger.info(f"MasterGrpcServer stopped ({self.address})")


# ---------------------------------------------------------------------------
# Worker Executor gRPC Servicer, Server & Clients
# ---------------------------------------------------------------------------

class WorkerExecutorServicer:
    """gRPC handler adapter for cluster.WorkerExecutor backed by WorkerNode."""

    SERVICE_NAME = "cluster.WorkerExecutor"

    def __init__(self, worker_node: Any, activation_compression: Optional[str] = None):
        self.worker = worker_node
        self.activation_compression = activation_compression
        self.handler = ServiceRegistryHandler(
            self.SERVICE_NAME,
            {
                "ExecutePartition": self._execute_partition,
                "ClearCache": self._clear_cache,
            },
        )

    def _execute_partition(self, raw_req: bytes, context: Any) -> bytes:
        meta, tensor_bytes = decode_message(raw_req)
        request_id = meta.get("request_id", "")
        step = int(meta.get("step", 0))
        is_prefill = bool(meta.get("is_prefill", True))
        compression = meta.get("compression", self.activation_compression)

        try:
            hidden_states = deserialize_tensor(
                tensor_bytes,
                device=getattr(self.worker, "device_type", "cpu"),
            )
            output = self.worker.execute_partition(
                hidden_states,
                request_id=request_id,
                is_prefill=is_prefill,
            )
            out_bytes, shape, dtype = serialize_tensor(output, compression=compression)
            return encode_message(
                {
                    "success": True,
                    "request_id": request_id,
                    "step": step,
                    "tensor_shape": shape,
                    "tensor_dtype": dtype,
                    "error_message": "",
                },
                payload=out_bytes,
            )
        except Exception as exc:
            logger.error(f"[{self.worker.worker_id}] ExecutePartition error: {exc}")
            return encode_message({
                "success": False,
                "request_id": request_id,
                "step": step,
                "error_message": str(exc),
            })

    def _clear_cache(self, raw_req: bytes, context: Any) -> bytes:
        meta, _ = decode_message(raw_req)
        request_id = meta.get("request_id", "")
        self.worker.clear_request_cache(request_id)
        return encode_message({"success": True, "request_id": request_id})


class WorkerGrpcServer:
    """Runs a real grpc.Server exposing WorkerExecutor RPCs for a WorkerNode."""

    def __init__(
        self,
        worker_node: Any,
        host: str = "127.0.0.1",
        port: int = 0,
        max_workers: int = 4,
        activation_compression: Optional[str] = None,
        local_router: Optional[InProcessGrpcRouter] = None,
    ):
        self.worker = worker_node
        self.host = host
        self.requested_port = port
        self.bound_port: int = 0
        self.servicer = WorkerExecutorServicer(
            worker_node, activation_compression=activation_compression
        )
        self._server = grpc.server(futures.ThreadPoolExecutor(max_workers=max_workers))
        self._server.add_generic_rpc_handlers([self.servicer.handler.as_generic_handler()])
        self._local_router = local_router
        self._started = False

    @property
    def address(self) -> str:
        return f"{self.host}:{self.bound_port}"

    def start(self) -> int:
        if self._started:
            return self.bound_port
        self.bound_port = self._server.add_insecure_port(f"{self.host}:{self.requested_port}")
        if self.bound_port <= 0:
            raise RuntimeError(f"Failed to bind WorkerGrpcServer on {self.host}:{self.requested_port}")
        self._server.start()
        self._started = True
        if self._local_router is not None:
            self._local_router.register(self.address, self.servicer.handler)
        logger.info(f"WorkerGrpcServer [{self.worker.worker_id}] listening on {self.address}")
        return self.bound_port

    def stop(self, grace: float = 0.2) -> None:
        if self._local_router is not None and self.bound_port:
            self._local_router.unregister(self.address)
        if self._started:
            self._server.stop(grace=grace).wait(timeout=max(0.5, grace + 0.5))
            self._started = False
            logger.info(f"WorkerGrpcServer [{self.worker.worker_id}] stopped ({self.address})")


class _BaseGrpcClient:
    """Shared unary RPC invocation logic with fault injection, timeout, and retry."""

    def __init__(
        self,
        target: str,
        timeout_seconds: float = 5.0,
        max_retries: int = 1,
        fault_injector: Optional[NetworkFaultInjector] = None,
        local_router: Optional[InProcessGrpcRouter] = None,
        max_message_bytes: int = 64 * 1024 * 1024,
    ):
        self.target = target
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.fault_injector = fault_injector
        self.local_router = local_router
        self._channel: Optional[grpc.Channel] = None
        self._max_message_bytes = max_message_bytes

    def _get_channel(self) -> grpc.Channel:
        if self._channel is None:
            options = [
                ("grpc.max_send_message_length", self._max_message_bytes),
                ("grpc.max_receive_message_length", self._max_message_bytes),
            ]
            self._channel = grpc.insecure_channel(self.target, options=options)
        return self._channel

    def _invoke(self, full_method: str, metadata: Dict[str, Any], payload: bytes = b"") -> Tuple[Dict[str, Any], bytes]:
        raw_req = encode_message(metadata, payload=payload)
        last_err: Optional[Exception] = None

        for attempt in range(max(1, self.max_retries)):
            try:
                if self.fault_injector is not None:
                    self.fault_injector.maybe_inject(self.target, full_method)

                if self.local_router is not None:
                    raw_resp = self.local_router.invoke(self.target, full_method, raw_req)
                else:
                    rpc = self._get_channel().unary_unary(
                        full_method,
                        request_serializer=_bytes_identity,
                        response_deserializer=_bytes_identity,
                    )
                    raw_resp = rpc(raw_req, timeout=self.timeout_seconds)

                return decode_message(raw_resp)
            except GrpcTransportError as exc:
                last_err = exc
                retryable = exc.status_code in (
                    grpc.StatusCode.UNAVAILABLE,
                    grpc.StatusCode.DEADLINE_EXCEEDED,
                )
                if not retryable or attempt + 1 >= self.max_retries:
                    raise
            except grpc.RpcError as exc:
                code = exc.code()
                detail = exc.details() or str(exc)
                last_err = GrpcTransportError(code, detail)
                retryable = code in (
                    grpc.StatusCode.UNAVAILABLE,
                    grpc.StatusCode.DEADLINE_EXCEEDED,
                )
                if not retryable or attempt + 1 >= self.max_retries:
                    raise last_err from exc

        raise last_err or GrpcTransportError(grpc.StatusCode.UNKNOWN, "RPC failed")

    def close(self) -> None:
        if self._channel is not None:
            self._channel.close()
            self._channel = None


class MasterGrpcClient(_BaseGrpcClient):
    """Client stub for cluster.ClusterCoordinator RPCs."""

    def register_worker(
        self,
        worker_id: str,
        address: str,
        device_type: str = "cpu",
        total_memory_bytes: int = 8589934592,
        available_memory_bytes: int = 6442450944,
        auth_token: Optional[str] = None,
        auth_signature: Optional[str] = None,
        auth_timestamp: Optional[float] = None,
    ) -> Dict[str, Any]:
        meta: Dict[str, Any] = {
            "worker_id": worker_id,
            "address": address,
            "device_type": device_type,
            "total_memory_bytes": total_memory_bytes,
            "available_memory_bytes": available_memory_bytes,
        }
        if auth_token is not None:
            meta["auth_token"] = auth_token
            meta["auth_signature"] = auth_signature
            meta["auth_timestamp"] = auth_timestamp
        resp_meta, _ = self._invoke("/cluster.ClusterCoordinator/RegisterWorker", meta)
        return resp_meta

    def heartbeat(
        self,
        worker_id: str,
        available_memory_bytes: int,
        cpu_utilization: float = 0.0,
        gpu_utilization: float = 0.0,
        active_requests_count: int = 0,
    ) -> Dict[str, Any]:
        resp_meta, _ = self._invoke(
            "/cluster.ClusterCoordinator/Heartbeat",
            {
                "worker_id": worker_id,
                "available_memory_bytes": available_memory_bytes,
                "cpu_utilization": cpu_utilization,
                "gpu_utilization": gpu_utilization,
                "active_requests_count": active_requests_count,
            },
        )
        return resp_meta

    def load_partition(self, model_id: str, total_layers: int) -> Dict[str, Any]:
        resp_meta, _ = self._invoke(
            "/cluster.ClusterCoordinator/LoadPartition",
            {"model_id": model_id, "total_layers": total_layers},
        )
        return resp_meta


class WorkerGrpcClient(_BaseGrpcClient):
    """Client stub for cluster.WorkerExecutor RPCs."""

    def execute_partition(
        self,
        tensor: Any,
        request_id: str = "",
        step: int = 0,
        is_prefill: bool = True,
        compression: Optional[str] = None,
        device: str = "cpu",
    ) -> Any:
        raw_tensor, shape, dtype = serialize_tensor(tensor, compression=compression)
        meta = {
            "request_id": request_id,
            "step": step,
            "tensor_shape": shape,
            "tensor_dtype": dtype,
            "is_prefill": is_prefill,
            "compression": compression,
        }
        resp_meta, resp_bytes = self._invoke(
            "/cluster.WorkerExecutor/ExecutePartition", meta, payload=raw_tensor
        )
        if not resp_meta.get("success", False):
            raise GrpcTransportError(
                grpc.StatusCode.INTERNAL,
                resp_meta.get("error_message", "Remote ExecutePartition failed"),
            )
        return deserialize_tensor(resp_bytes, device=device)

    def clear_cache(self, request_id: str) -> bool:
        resp_meta, _ = self._invoke(
            "/cluster.WorkerExecutor/ClearCache",
            {"request_id": request_id},
        )
        return bool(resp_meta.get("success", False))

