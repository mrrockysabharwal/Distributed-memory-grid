"""Megatron-style tensor-parallel linear layers for PyTorch models.

Column parallelism shards output channels; row parallelism shards input
channels and sums partial outputs across the process group. These primitives
are building blocks for architecture-specific Transformer block adapters.
"""
from typing import Any, Optional

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    from torch.distributed.nn import functional as dist_nn
    HAS_TORCH = True
except ImportError:
    torch = nn = F = dist_nn = None
    HAS_TORCH = False


def _require_distributed(group: Any = None) -> tuple[int, int]:
    if not HAS_TORCH:
        raise RuntimeError("Tensor parallelism requires PyTorch")
    if not torch.distributed.is_available() or not torch.distributed.is_initialized():
        raise RuntimeError("Initialize torch.distributed before using tensor parallel layers")
    return torch.distributed.get_world_size(group), torch.distributed.get_rank(group)


def _check_divisible(size: int, world_size: int, label: str) -> int:
    if size <= 0 or size % world_size:
        raise ValueError(f"{label} ({size}) must be positive and divisible by world size ({world_size})")
    return size // world_size


if HAS_TORCH:
    class ColumnParallelLinear(nn.Module):
        """Linear layer whose output features are split across ranks."""

        def __init__(self, in_features: int, out_features: int, bias: bool = True,
                     gather_output: bool = True, group: Any = None,
                     device: Any = None, dtype: Any = None):
            super().__init__()
            self.world_size, self.rank = _require_distributed(group)
            self.group = group
            self.in_features, self.out_features = in_features, out_features
            self.local_out_features = _check_divisible(out_features, self.world_size, "out_features")
            self.gather_output = gather_output
            factory = {"device": device, "dtype": dtype}
            self.weight = nn.Parameter(torch.empty(self.local_out_features, in_features, **factory))
            self.bias = nn.Parameter(torch.empty(self.local_out_features, **factory)) if bias else None
            nn.init.kaiming_uniform_(self.weight, a=5 ** 0.5)
            if self.bias is not None:
                nn.init.zeros_(self.bias)

        @classmethod
        def from_linear(cls, linear: Any, group: Any = None, gather_output: bool = True):
            world_size, rank = _require_distributed(group)
            _check_divisible(linear.out_features, world_size, "out_features")
            layer = cls(linear.in_features, linear.out_features, linear.bias is not None,
                        gather_output, group, linear.weight.device, linear.weight.dtype)
            start = rank * layer.local_out_features
            with torch.no_grad():
                layer.weight.copy_(linear.weight[start:start + layer.local_out_features])
                if layer.bias is not None:
                    layer.bias.copy_(linear.bias[start:start + layer.local_out_features])
            return layer

        def forward(self, inputs: Any):
            local = F.linear(inputs, self.weight, self.bias)
            if not self.gather_output or self.world_size == 1:
                return local
            return torch.cat(dist_nn.all_gather(local, group=self.group), dim=-1)


    class RowParallelLinear(nn.Module):
        """Linear layer whose input features are split and outputs are summed."""

        def __init__(self, in_features: int, out_features: int, bias: bool = True,
                     input_is_parallel: bool = False, group: Any = None,
                     device: Any = None, dtype: Any = None):
            super().__init__()
            self.world_size, self.rank = _require_distributed(group)
            self.group = group
            self.in_features, self.out_features = in_features, out_features
            self.local_in_features = _check_divisible(in_features, self.world_size, "in_features")
            self.input_is_parallel = input_is_parallel
            factory = {"device": device, "dtype": dtype}
            self.weight = nn.Parameter(torch.empty(out_features, self.local_in_features, **factory))
            self.bias = nn.Parameter(torch.empty(out_features, **factory)) if bias else None
            nn.init.kaiming_uniform_(self.weight, a=5 ** 0.5)
            if self.bias is not None:
                nn.init.zeros_(self.bias)

        @classmethod
        def from_linear(cls, linear: Any, group: Any = None, input_is_parallel: bool = False):
            world_size, rank = _require_distributed(group)
            _check_divisible(linear.in_features, world_size, "in_features")
            layer = cls(linear.in_features, linear.out_features, linear.bias is not None,
                        input_is_parallel, group, linear.weight.device, linear.weight.dtype)
            start = rank * layer.local_in_features
            with torch.no_grad():
                layer.weight.copy_(linear.weight[:, start:start + layer.local_in_features])
                if layer.bias is not None:
                    layer.bias.copy_(linear.bias)
            return layer

        def forward(self, inputs: Any):
            if self.input_is_parallel:
                if inputs.shape[-1] != self.local_in_features:
                    raise ValueError(f"Expected local input width {self.local_in_features}, got {inputs.shape[-1]}")
                local_inputs = inputs
            else:
                if inputs.shape[-1] != self.in_features:
                    raise ValueError(f"Expected input width {self.in_features}, got {inputs.shape[-1]}")
                local_inputs = inputs.chunk(self.world_size, dim=-1)[self.rank].contiguous()
            local = F.linear(local_inputs, self.weight, None)
            output = dist_nn.all_reduce(local, op=torch.distributed.ReduceOp.SUM, group=self.group) \
                if self.world_size > 1 else local
            return output + self.bias if self.bias is not None else output
else:
    class ColumnParallelLinear:
        def __init__(self, *args: Any, **kwargs: Any):
            _require_distributed()

    class RowParallelLinear:
        def __init__(self, *args: Any, **kwargs: Any):
            _require_distributed()
