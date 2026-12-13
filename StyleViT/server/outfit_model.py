"""StyleViT outfit-compatibility model: frozen ViT-B/16 features + trained transformer scorer."""

import threading
from io import BytesIO
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torchvision import models

CHECKPOINT = Path(__file__).parent / "models" / "scorer_vit_b16_seed1.pt"
EMBEDDING_TABLE = "item_embeddings"
EMBEDDING_SIZE = 768

# Wardrobe category -> Polyvore category name used during training.
POLYVORE_CATEGORY = {
    "tops": "tops",
    "bottoms": "bottoms",
    "outerwear": "outerwear",
    "footwear": "shoes",
}

_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32) * 255
_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32) * 255


class OutfitScorer(nn.Module):
    """Same architecture as in training (do not change)."""

    def __init__(self, in_dim, n_categories, d=256, heads=4, layers=2, dropout=0.1):
        super().__init__()
        self.norm = nn.LayerNorm(in_dim)
        self.proj = nn.Linear(in_dim, d)
        self.category = nn.Embedding(n_categories, d)
        self.cls = nn.Parameter(torch.randn(1, 1, d) * 0.02)
        block = nn.TransformerEncoderLayer(
            d, heads, dim_feedforward=2 * d, dropout=dropout, batch_first=True, norm_first=True
        )
        self.encoder = nn.TransformerEncoder(block, layers, enable_nested_tensor=False)
        self.head = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, 1))

    def forward(self, x, c, mask):
        tokens = self.proj(self.norm(x)) + self.category(c)
        tokens = torch.cat([self.cls.expand(tokens.size(0), -1, -1), tokens], dim=1)
        pad = torch.cat([torch.zeros_like(mask[:, :1]), mask], dim=1)
        return self.head(self.encoder(tokens, src_key_padding_mask=pad)[:, 0]).squeeze(-1)


_lock = threading.Lock()
_state = {}


def _load(pretrained=True):
    """Loads the ViT and the trained scorer once, on first use."""
    with _lock:
        if _state:
            return _state
        weights = models.ViT_B_16_Weights.IMAGENET1K_V1 if pretrained else None
        vit = models.vit_b_16(weights=weights)
        vit.heads = nn.Identity()
        vit.eval()

        checkpoint = torch.load(CHECKPOINT, map_location="cpu", weights_only=True)
        categories = list(checkpoint["categories"])
        scorer = OutfitScorer(checkpoint["in_dim"], len(categories))
        scorer.load_state_dict(checkpoint["state_dict"])
        scorer.eval()
        _state.update(vit=vit, scorer=scorer, categories=categories)
        return _state


def _to_rgb(image):
    # Transparent cut-outs are placed on white, like Polyvore's product photos.
    if image.mode in ("RGBA", "LA") or "transparency" in image.info:
        rgba = image.convert("RGBA")
        white = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return Image.alpha_composite(white, rgba).convert("RGB")
    return image.convert("RGB")


def embed_image(image):
    """768-number ViT-B/16 feature for one garment image (same preprocessing as training)."""
    state = _load()
    rgb = _to_rgb(image).resize((224, 224), Image.BICUBIC)
    pixels = (np.asarray(rgb, dtype=np.float32) - _MEAN) / _STD
    batch = torch.from_numpy(pixels).permute(2, 0, 1).unsqueeze(0)
    with torch.inference_mode():
        return state["vit"](batch)[0].numpy().astype(np.float32)


def _embedding_for(client, item, bucket):
    """Returns the item's feature vector, computing and saving it the first time."""
    try:
        found = (
            client.table(EMBEDDING_TABLE)
            .select("embedding")
            .eq("item_id", item["id"])
            .limit(1)
            .execute()
        )
        if found.data and len(found.data[0]["embedding"]) == EMBEDDING_SIZE:
            return np.asarray(found.data[0]["embedding"], dtype=np.float32)
    except Exception:
        pass  # no saved copy available: compute it below

    raw = client.storage.from_(bucket).download(item["storage_path"])
    with Image.open(BytesIO(raw)) as image:
        embedding = embed_image(image)

    try:
        client.table(EMBEDDING_TABLE).upsert(
            {
                "item_id": item["id"],
                "user_id": item["user_id"],
                "embedding": embedding.tolist(),
            }
        ).execute()
    except Exception:
        pass  # saving is only a speed-up
    return embedding


def score_items(client, items, bucket):
    """Compatibility of an outfit (a list of wardrobe rows) as a 0-100 score."""
    state = _load()
    unknown = state["categories"].index("unknown")
    features, category_ids = [], []
    for item in items:
        features.append(_embedding_for(client, item, bucket))
        name = POLYVORE_CATEGORY.get(item.get("category"), "unknown")
        category_ids.append(
            state["categories"].index(name) if name in state["categories"] else unknown
        )

    x = torch.from_numpy(np.stack(features)).unsqueeze(0)
    c = torch.tensor(category_ids).unsqueeze(0)
    mask = torch.zeros(1, len(items), dtype=torch.bool)
    with torch.inference_mode():
        probability = torch.sigmoid(state["scorer"](x, c, mask))[0].item()
    return probability * 100.0