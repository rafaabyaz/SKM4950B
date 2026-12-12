from functools import lru_cache
from pathlib import Path
from typing import Callable, TypeAlias

import torch
from PIL import Image
from torch import Tensor, nn
from torch.nn import functional as F
from torchvision.models import ViT_B_16_Weights, vit_b_16

ImageInput: TypeAlias = Image.Image | str | Path


@lru_cache(maxsize=1)
def _load_model() -> tuple[
    nn.Module, Callable[[Image.Image], Tensor], torch.device
]:
    weights = ViT_B_16_Weights.DEFAULT
    model = vit_b_16(weights=weights)
    model.heads = nn.Identity()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    model.eval()
    return model, weights.transforms(), device


def _to_rgb(image: Image.Image) -> Image.Image:
    # Transparent cut-outs are placed on white so they look like product photos.
    if image.mode in ("RGBA", "LA") or "transparency" in image.info:
        rgba = image.convert("RGBA")
        white = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return Image.alpha_composite(white, rgba).convert("RGB")
    return image.convert("RGB")

def _prepare_image(
    image: ImageInput, transform: Callable[[Image.Image], Tensor]
) -> Tensor:
    if isinstance(image, Image.Image):
        return transform(_to_rgb(image))

    with Image.open(image) as opened_image:
        return transform(_to_rgb(opened_image))

def outfit_compatibility(image1: ImageInput, image2: ImageInput) -> float:
    """Return a 0–100 visual-similarity score for two clothing images.

    The score linearly maps cosine similarity from [-1, 1] to [0, 100].
    It is a visual similarity estimate from ImageNet-pretrained features, not
    a calibrated measure of whether two garments form a stylish outfit.
    """
    model, transform, device = _load_model()
    batch = torch.stack(
        [_prepare_image(image1, transform), _prepare_image(image2, transform)]
    ).to(device)

    with torch.inference_mode():
        embeddings = F.normalize(model(batch), p=2, dim=1)
        cosine_similarity = torch.sum(embeddings[0] * embeddings[1]).item()

    return max(0.0, min(100.0, (cosine_similarity + 1.0) * 50.0))
