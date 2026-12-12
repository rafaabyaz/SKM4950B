import { useEffect, useRef, useState } from "react";
import { detectPose } from "../lib/pose.js";
import {
  drawGarment,
  drawSkeleton,
  drawTop,
  fitBottom,
  fitFixed,
  hasTorso,
  loadImage,
  prepareGarment,
} from "../lib/garment.js";

const MAX_CANVAS_SIDE = 960;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

function VirtualTryOn({
  items,
  initialTopId = "",
  initialBottomId = "",
}) {
  const tops = items.filter(
    (item) => item.category === "tops" || item.category === "outerwear",
  );
  const bottoms = items.filter((item) => item.category === "bottoms");
  const [topId, setTopId] = useState(String(initialTopId));
  const [bottomId, setBottomId] = useState(String(initialBottomId));
  const [scale, setScale] = useState(1);
  const [mode, setMode] = useState("pose_aware");
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [captureStatus, setCaptureStatus] = useState("");
  const [person, setPerson] = useState(null);
  const [landmarks, setLandmarks] = useState(null);
  const [detectMs, setDetectMs] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [topGarment, setTopGarment] = useState(null);
  const [bottomGarment, setBottomGarment] = useState(null);
  const [consoleLines, setConsoleLines] = useState(["> WAITING FOR A FULL-BODY PHOTO"]);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);

  const selectedTop = tops.find((item) => String(item.id) === topId) ?? tops[0];
  const selectedBottom =
    bottoms.find((item) => String(item.id) === bottomId) ?? bottoms[0];
  const topUrl = selectedTop?.image_url;
  const bottomUrl = selectedBottom?.image_url;
  const readyTop = topGarment && topGarment.url === topUrl ? topGarment : null;
  const readyBottom =
    bottomGarment && bottomGarment.url === bottomUrl ? bottomGarment : null;

  const log = (line) => setConsoleLines((lines) => [...lines, line].slice(-5));

  function selectNextAsset(assetItems, currentItem, setAssetId) {
    if (assetItems.length < 2) return;
    const currentIndex = assetItems.findIndex((item) => item.id === currentItem?.id);
    const nextItem = assetItems[(currentIndex + 1) % assetItems.length];
    setAssetId(String(nextItem.id));
  }

  // Prepare (clean + measure) the selected garments whenever they change.
  useEffect(() => {
    if (!topUrl) {
      setTopGarment(null);
      return undefined;
    }
    let cancelled = false;
    prepareGarment(topUrl)
      .then((prepared) => {
        if (!cancelled) setTopGarment({ url: topUrl, ...prepared });
      })
      .catch((error) => {
        if (cancelled) return;
        setTopGarment(null);
        log(`> UPPER GARMENT FAILED: ${error.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [topUrl]);

  useEffect(() => {
    if (!bottomUrl) {
      setBottomGarment(null);
      return undefined;
    }
    let cancelled = false;
    prepareGarment(bottomUrl)
      .then((prepared) => {
        if (!cancelled) setBottomGarment({ url: bottomUrl, ...prepared });
      })
      .catch((error) => {
        if (cancelled) return;
        setBottomGarment(null);
        log(`> LOWER GARMENT FAILED: ${error.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [bottomUrl]);

  // Draw the person, then the garments, then (optionally) the skeleton.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !person) return;

    canvas.width = person.width;
    canvas.height = person.height;
    const context = canvas.getContext("2d");
    context.drawImage(person.canvas, 0, 0);

    const layers = [
      { kind: "bottom", garment: readyBottom },
      { kind: "top", garment: readyTop },
    ];
    for (const { kind, garment } of layers) {
      if (!garment) continue;
            if (mode === "fixed_overlay") {
        const matrix = fitFixed(kind, garment.bounds, person.width, person.height, scale);
        drawGarment(context, garment.canvas, matrix);
      } else if (landmarks && kind === "top") {
        drawTop(context, garment, landmarks, person.width, person.height, scale);
      } else if (landmarks) {
        const matrix = fitBottom(landmarks, garment.bounds, person.width, person.height, scale);
        drawGarment(context, garment.canvas, matrix);
      }
    }

    if (showSkeleton && landmarks) {
      drawSkeleton(context, landmarks, person.width, person.height);
    }
  }, [person, landmarks, readyTop, readyBottom, mode, scale, showSkeleton]);

  async function handlePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      log("> THAT FILE IS NOT AN IMAGE");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      log("> PHOTO IS OVER 10 MB, USE A SMALLER ONE");
      return;
    }

    const url = URL.createObjectURL(file);
    setIsBusy(true);
    try {
      log("> LOADING PHOTO...");
      const image = await loadImage(url);
      const shrink = Math.min(1, MAX_CANVAS_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.round(image.naturalWidth * shrink);
      const height = Math.round(image.naturalHeight * shrink);

      // Detect on the same pixels we display, so landmarks always line up.
      const photoCanvas = document.createElement("canvas");
      photoCanvas.width = width;
      photoCanvas.height = height;
      photoCanvas.getContext("2d").drawImage(image, 0, 0, width, height);

      log("> LOADING POSE MODEL (FIRST TIME TAKES A FEW SECONDS)...");
      const { landmarks: found, ms } = await detectPose(photoCanvas);

      setPerson({ canvas: photoCanvas, width, height });
      setLandmarks(found);
      setDetectMs(ms);
      if (!found) {
        log("> NO PERSON FOUND. TRY A CLEAR FULL-BODY PHOTO.");
      } else if (!hasTorso(found)) {
        log("> SHOULDERS OR HIPS NOT VISIBLE. USE A FULL-BODY PHOTO.");
      } else {
        log(`> POSE DETECTED: ${found.length} LANDMARKS IN ${Math.round(ms)} MS`);
      }
    } catch (error) {
      log(`> ERROR: ${error.message}`);
    } finally {
      URL.revokeObjectURL(url);
      setIsBusy(false);
    }
  }

  function captureCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) {
      setCaptureStatus("Upload a photo first.");
      return;
    }
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          setCaptureStatus("Capture failed.");
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "stylevit-tryon.png";
        link.click();
        URL.revokeObjectURL(url);
        setCaptureStatus("TRY-ON IMAGE SAVED");
      }, "image/png");
    } catch {
      setCaptureStatus("Capture blocked by the browser.");
    }
  }

  return (
    <section
      aria-labelledby="virtual-try-on-title"
      className="try-on-section"
      id="virtual-try-on"
    >
      <div className="try-on-layout">
        <div className="try-on-main">
          <div className="try-on-heading">
            <div className="try-on-title-block">
              <p className="try-on-module-label">MODULE: VIRTUAL TRY-ON</p>
              <h1 id="virtual-try-on-title">POSE AWARE CANVAS</h1>
            </div>
            <div className="try-on-live-status">
              <span>{person ? "PHOTO LOADED" : "NO PHOTO"}</span>
              <span>
                {detectMs === null ? "DETECTION IDLE" : `${Math.round(detectMs)}ms DETECTION`}
              </span>
            </div>
          </div>
          <section aria-label="Try-on viewport" className="try-on-stage">
            {person ? (
              <canvas
                aria-label="Your photo with the selected garments fitted to your pose"
                className="try-on-canvas"
                ref={canvasRef}
              />
            ) : (
              <div className="try-on-empty">
                <p>{isBusy ? "Detecting pose..." : "Upload a full-body photo to begin."}</p>
                <small>
                  Stand facing the camera with your shoulders, hips and ankles in frame.
                  Your photo is processed in your browser and is never uploaded.
                </small>
              </div>
            )}
          </section>
        </div>

        <aside className="try-on-controls">
          <div className="try-on-control-heading">
            <h2>SYSTEM CONTROLS</h2>
            <span>CALIBRATION &amp; OUTPUT</span>
          </div>

          <input
            accept="image/*"
            hidden
            onChange={handlePhoto}
            ref={fileInputRef}
            type="file"
          />
          <button
            className="outline-button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            {isBusy ? "WORKING..." : person ? "CHANGE PHOTO" : "UPLOAD PHOTO"}
          </button>

          <label className="try-on-select">
            <span>FITTING MODE</span>
            <select onChange={(event) => setMode(event.target.value)} value={mode}>
              <option value="pose_aware">Pose-aware (affine transform)</option>
              <option value="fixed_overlay">Fixed overlay (baseline)</option>
            </select>
          </label>
          <label className="fit-scale-control">
            <span>SCALE MULTIPLIER</span>
            <input
              max="1.3"
              min="0.7"
              onChange={(event) => setScale(Number(event.target.value))}
              step="0.05"
              type="range"
              value={scale}
            />
            <span className="fit-scale-labels">
              <span>0.7x</span>
              <span>{scale.toFixed(2)}x</span>
              <span>1.3x</span>
            </span>
          </label>
          <label className="try-on-toggle">
            <input
              checked={showSkeleton}
              onChange={(event) => setShowSkeleton(event.target.checked)}
              type="checkbox"
            />
            <span>SHOW DETECTED SKELETON</span>
          </label>

          <div className="try-on-assets-heading">OBJECT ASSETS</div>
          <div aria-label="Selected upper garment" className="try-on-asset-list">
            {selectedTop ? (
              <button
                aria-label={`Select another upper asset, current: ${selectedTop.filename}`}
                aria-pressed="true"
                className="try-on-asset selected"
                onClick={() => selectNextAsset(tops, selectedTop, setTopId)}
                type="button"
              >
                <img alt="" src={selectedTop.image_url} />
                <span className="try-on-asset-copy">
                  <strong>{selectedTop.filename}</strong>
                  <small>{selectedTop.category.toUpperCase()}</small>
                </span>
                <span aria-hidden="true" className="try-on-asset-check">✓</span>
              </button>
            ) : (
              <p className="try-on-hint">Add a top to your wardrobe to select an upper asset.</p>
            )}
          </div>
          <div aria-label="Selected lower garment" className="try-on-asset-list">
            {selectedBottom ? (
              <button
                aria-label={`Select another lower asset, current: ${selectedBottom.filename}`}
                aria-pressed="true"
                className="try-on-asset"
                onClick={() => selectNextAsset(bottoms, selectedBottom, setBottomId)}
                type="button"
              >
                <img alt="" src={selectedBottom.image_url} />
                <span className="try-on-asset-copy">
                  <strong>{selectedBottom.filename}</strong>
                  <small>{selectedBottom.category.toUpperCase()}</small>
                </span>
              </button>
            ) : (
              <p className="try-on-hint">Add bottoms to your wardrobe to select a lower asset.</p>
            )}
          </div>

          <div className="try-on-actions">
            <button
              className="outline-button"
              onClick={() => setScale(1)}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16">
                <path d="M2 4h12M2 8h12M2 12h12M5 2v4m6 0v4M7 10v4" />
              </svg>
              ADJUST FIT
            </button>
            <button
              className="black-button"
              disabled={!person}
              onClick={captureCanvas}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20">
                <path d="M3 6h3l1.5-2h5L14 6h3v10H3V6Zm7 2.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
              </svg>
              CAPTURE
            </button>
            {captureStatus && (
              <span aria-live="polite" className="try-on-capture-status">
                {captureStatus}
              </span>
            )}
          </div>

          <div aria-label="Processing console" className="try-on-console">
            {consoleLines.map((line, index) => (
              <p key={`${index}-${line}`}>{line}</p>
            ))}
          </div>
        </aside>
      </div>
    </section>
  );
}

export default VirtualTryOn;