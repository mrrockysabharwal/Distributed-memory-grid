"""
Unit tests for model layer slicing and mathematical equivalence.
Maintained by Member 2 (AI / Model Engineer).
"""
import pytest

try:
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from backend.inference.model_loader import ModelPartitionLoader, BlockPartitionStage
    from backend.worker.executor import PartitionExecutor
    HAS_DEPS = True
except ImportError:
    HAS_DEPS = False


@pytest.mark.skipif(not HAS_DEPS, reason="PyTorch or Transformers not installed in environment")
def test_partitioned_forward_pass_matches_single_node():
    """Verify that 2-worker partition produces identical logits to intact HuggingFace model."""
    model_id = "distilgpt2"
    device = "cpu"

    # 1. Load vanilla HuggingFace model (golden baseline)
    vanilla_model = AutoModelForCausalLM.from_pretrained(model_id).to(device)
    vanilla_model.eval()

    tokenizer = AutoTokenizer.from_pretrained(model_id)
    prompt = "Distributed systems enable scalable AI"
    input_ids = tokenizer.encode(prompt, return_tensors="pt").to(device)

    with torch.no_grad():
        golden_logits = vanilla_model(input_ids).logits

    # 2. Extract components using ModelPartitionLoader
    loader = ModelPartitionLoader(model_id=model_id, device=device)
    embeddings, blocks, head, total_layers = loader.extract_components(vanilla_model)

    assert total_layers == 6, f"Expected 6 layers for distilgpt2, got {total_layers}"

    # 3. Partition across 2 workers (Layers 0-2 and 3-5)
    worker_1_blocks = BlockPartitionStage(blocks[0:3], start_layer=0, end_layer=2)
    worker_1 = PartitionExecutor(
        start_layer=0,
        end_layer=2,
        total_layers=total_layers,
        embedding_stage=embeddings,
        block_stage=worker_1_blocks,
        head_stage=None,
        device=device,
    )

    worker_2_blocks = BlockPartitionStage(blocks[3:6], start_layer=3, end_layer=5)
    worker_2 = PartitionExecutor(
        start_layer=3,
        end_layer=5,
        total_layers=total_layers,
        embedding_stage=None,
        block_stage=worker_2_blocks,
        head_stage=head,
        device=device,
    )

    # 4. Pipeline execution: Worker 1 -> Worker 2
    with torch.no_grad():
        activations_w1 = worker_1.forward(input_ids)
        partitioned_logits = worker_2.forward(activations_w1)

    # 5. Assertions
    assert partitioned_logits.shape == golden_logits.shape
    max_diff = torch.max(torch.abs(partitioned_logits - golden_logits)).item()
    print(f"\n[Test Result] Max difference between vanilla and partitioned: {max_diff:.2e}")

    # Logits match within floating-point tolerance
    assert torch.allclose(partitioned_logits, golden_logits, atol=1e-4)

    # Next predicted token is 100% identical
    vanilla_next_token = torch.argmax(golden_logits[:, -1, :], dim=-1).item()
    partitioned_next_token = torch.argmax(partitioned_logits[:, -1, :], dim=-1).item()
    assert vanilla_next_token == partitioned_next_token


@pytest.mark.skipif(not HAS_DEPS, reason="PyTorch or Transformers not installed in environment")
def test_three_worker_partition():
    """Verify slicing across 3 workers (Layers 0-1, 2-3, 4-5)."""
    model_id = "distilgpt2"
    device = "cpu"

    vanilla_model = AutoModelForCausalLM.from_pretrained(model_id).to(device)
    vanilla_model.eval()

    tokenizer = AutoTokenizer.from_pretrained(model_id)
    input_ids = tokenizer.encode("Testing three stages pipeline", return_tensors="pt").to(device)

    with torch.no_grad():
        golden_logits = vanilla_model(input_ids).logits

    loader = ModelPartitionLoader(model_id=model_id, device=device)
    embeddings, blocks, head, total_layers = loader.extract_components(vanilla_model)

    w1 = PartitionExecutor(0, 1, total_layers=total_layers, embedding_stage=embeddings, block_stage=BlockPartitionStage(blocks[0:2], 0, 1), device=device)
    w2 = PartitionExecutor(2, 3, total_layers=total_layers, block_stage=BlockPartitionStage(blocks[2:4], 2, 3), device=device)
    w3 = PartitionExecutor(4, 5, total_layers=total_layers, block_stage=BlockPartitionStage(blocks[4:6], 4, 5), head_stage=head, device=device)

    with torch.no_grad():
        act1 = w1.forward(input_ids)
        act2 = w2.forward(act1)
        final_logits = w3.forward(act2)

    assert torch.allclose(final_logits, golden_logits, atol=1e-4)


@pytest.mark.skipif(not HAS_DEPS, reason="PyTorch or Transformers not installed in environment")
def test_backwards_compatibility_original_api():
    """Verifies that the original extract_layers() and load_layers() methods still work without error."""
    loader = ModelPartitionLoader(model_id="distilgpt2", device="cpu")
    embeddings, blocks, (ln_f, lm_head) = loader.extract_layers()

    assert len(blocks) == 6
    assert embeddings is not None
    assert ln_f is not None and lm_head is not None

    # Test original PartitionExecutor usage
    executor = PartitionExecutor(start_layer=0, end_layer=2, device="cpu")
    executor.load_layers(blocks[0:3])

    test_tensor = torch.randn(1, 4, 768)
    out = executor.forward(test_tensor)
    assert out.shape == test_tensor.shape




    .