from io import BytesIO
import os
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel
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
    allow_methods=["GET", "POST"],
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

    file.file.seek(0, 2)
    file_size_bytes = file.file.tell()
    file.file.seek(0)

    extension = Path(file.filename or "").suffix
    storage_path = f"{user_id}/{uuid4().hex}{extension}"
    supabase.storage.from_(STORAGE_BUCKET).upload(
        storage_path,
        file.file.read(),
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