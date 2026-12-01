"""Distributed tensor communication and pipeline parallelism primitives."""

from backend.distributed.tensor_parallel import ColumnParallelLinear, RowParallelLinear

__all__ = ["ColumnParallelLinear", "RowParallelLinear"]

