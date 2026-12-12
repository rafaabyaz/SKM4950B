from io import BytesIO
import os
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps
from pydantic import BaseModel
from rembg import new_session, remove
from supabase import Client, create_client

from ai_model import outfit_compatibility

load_dotenv(Path(__file__).with_name(".env"))

supabase_url = os.getenv("SUPABASE_URL")
supabase_key = os.getenv("SUPABASE_KEY")
supabase: Client | None = (
    create_client(supabase_url, supabase_key)
    if supabase_url and supabase_key
    else None
)

STORAGE_BUCKET = "wardrobe_images"
CLOTHING_TABLE = "clothing_items"
CUTOUT_MODEL = "u2net"
_cutout_session = None

def make_cutout(raw_image: bytes) -> bytes:
    """Remove the background from a garment photo and return a transparent PNG."""
    global _cutout_session
    if _cutout_session is None:
        _cutout_session = new_session(CUTOUT_MODEL)

    with Image.open(BytesIO(raw_image)) as opened_image:
        image = ImageOps.exif_transpose(opened_image).convert("RGBA")
    image.thumbnail((1024, 1024))

    cutout = remove(image, session=_cutout_session)
    output = BytesIO()
    cutout.save(output, format="PNG")
    return output.getvalue()

def get_current_user_id(authorization: str | None = Header(default=None)) -> str:
    """Resolve the signed-in user's id from the Supabase access token."""
    if supabase is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in to continue.")

    token = authorization.split(" ", 1)[1].strip()
    try:
        response = supabase.auth.get_user(token)
    except Exception as exc:
        raise HTTPException(
            status_code=401, detail="Your session is invalid or has expired."
        ) from exc
    if response is None or response.user is None:
        raise HTTPException(
            status_code=401, detail="Your session is invalid or has expired."
        )
    return response.user.id

class OutfitCompatibilityRequest(BaseModel):
    top_id: str
    bottom_id: str


app = FastAPI(
    title="StyleViT API",
    description="Backend API for the StyleViT personal styling system.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"https://.*\.app\.github\.dev",
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/clothing-items/", tags=["wardrobe"])
def get_clothing_items(user_id: str = Depends(get_current_user_id)) -> dict:
    if supabase is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.",
        )

    result = (
        supabase.table(CLOTHING_TABLE)
        .select("*")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    items = []
    for item in result.data:
        signed_image = supabase.storage.from_(STORAGE_BUCKET).create_signed_url(
            item["storage_path"], 3600
        )
        items.append({**item, "image_url": signed_image["signedURL"]})

    return {"items": items}


@app.post("/outfit-compatibility/", tags=["wardrobe"])
def get_outfit_compatibility(
    request: OutfitCompatibilityRequest,
    user_id: str = Depends(get_current_user_id),
) -> dict:
    if supabase is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.",
        )

    top_result = (
        supabase.table(CLOTHING_TABLE)
        .select("*")
        .eq("id", request.top_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    bottom_result = (
        supabase.table(CLOTHING_TABLE)
        .select("*")
        .eq("id", request.bottom_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )

    if not top_result.data or not bottom_result.data:
        raise HTTPException(status_code=404, detail="One or both clothing items were not found.")

    top_item = top_result.data[0]
    bottom_item = bottom_result.data[0]
    if top_item.get("category") != "tops" or bottom_item.get("category") != "bottoms":
        raise HTTPException(
            status_code=422,
            detail="Select a top and a bottom to generate an outfit recommendation.",
        )

    top_image_bytes = supabase.storage.from_(STORAGE_BUCKET).download(
        top_item["storage_path"]
    )
    bottom_image_bytes = supabase.storage.from_(STORAGE_BUCKET).download(
        bottom_item["storage_path"]
    )
    with (
        Image.open(BytesIO(top_image_bytes)) as top_image,
        Image.open(BytesIO(bottom_image_bytes)) as bottom_image,
    ):
        score = round(outfit_compatibility(top_image, bottom_image), 1)

    if score >= 70:
        recommendation = "A promising visual match"
    elif score >= 45:
        recommendation = "A balanced pairing to explore"
    else:
        recommendation = "A more unexpected combination"

    return {
        "compatibility_percentage": score,
        "recommendation": recommendation,
        "top_item": top_item,
        "bottom_item": bottom_item,
    }

@app.delete("/clothing-items/{item_id}", tags=["wardrobe"])
def delete_clothing_item(
    item_id: str,
    user_id: str = Depends(get_current_user_id),
) -> dict:
    if supabase is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.",
        )

    found = (
        supabase.table(CLOTHING_TABLE)
        .select("id, storage_path")
        .eq("id", item_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not found.data:
        raise HTTPException(status_code=404, detail="Item not found.")

    supabase.table(CLOTHING_TABLE).delete().eq("id", item_id).eq(
        "user_id", user_id
    ).execute()

    # The row is gone; a leftover image file is harmless if removal fails.
    try:
        supabase.storage.from_(STORAGE_BUCKET).remove([found.data[0]["storage_path"]])
    except Exception:
        pass

    return {"deleted": item_id}


@app.post("/upload-clothing/", tags=["wardrobe"])
def upload_clothing(
    file: UploadFile = File(...),
    category: str = Form(...),
    user_id: str = Depends(get_current_user_id),
) -> dict:
    if supabase is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY.",
        )

    if category not in {"tops", "bottoms", "outerwear", "footwear"}:
        raise HTTPException(status_code=422, detail="Invalid clothing category.")

    content_type = file.content_type or ""
    if not content_type.startswith("image/"):
        raise HTTPException(
            status_code=415,
            detail="The uploaded file must be an image.",
        )

    upload_bytes = file.file.read()
    extension = Path(file.filename or "").suffix
    try:
        upload_bytes = make_cutout(upload_bytes)
        content_type = "image/png"
        extension = ".png"
    except Exception:
        pass  # keep the original photo if the cut-out fails

    file_size_bytes = len(upload_bytes)
    storage_path = f"{user_id}/{uuid4().hex}{extension}"
    supabase.storage.from_(STORAGE_BUCKET).upload(
        storage_path,
        upload_bytes,
        file_options={"content-type": content_type, "upsert": "false"},
    )

    metadata = {
        "user_id": user_id,
        "filename": file.filename or "upload",
        "storage_path": storage_path,
        "content_type": content_type,
        "file_size_bytes": file_size_bytes,
        "category": category,
    }
    result = supabase.table(CLOTHING_TABLE).insert(metadata).execute()

    return {"item": result.data[0] if result.data else metadata}