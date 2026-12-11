import { useState } from "react";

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
  const [fittingModel, setFittingModel] = useState("silhouette_match");
  const [captureStatus, setCaptureStatus] = useState("");
  const selectedTop = tops.find((item) => String(item.id) === topId) ?? tops[0];
  const selectedBottom =
    bottoms.find((item) => String(item.id) === bottomId) ?? bottoms[0];

  function selectNextAsset(assetItems, currentItem, setAssetId) {
    if (assetItems.length < 2) return;
    const currentIndex = assetItems.findIndex((item) => item.id === currentItem?.id);
    const nextItem = assetItems[(currentIndex + 1) % assetItems.length];
    setAssetId(String(nextItem.id));
  }

  function captureCanvas() {
    const svg = document.getElementById("pose-canvas-svg");
    if (!svg) {
      setCaptureStatus("Canvas capture is unavailable.");
      return;
    }

    const source = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "stylevit-pose-canvas.svg";
    link.click();
    URL.revokeObjectURL(url);
    setCaptureStatus("POSE CANVAS CAPTURED");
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
              <span>LIVE STREAM</span>
              <span>0.024ms LATENCY</span>
            </div>
          </div>
          <section aria-label="Pose estimation viewport" className="try-on-stage">
            <svg
              aria-label="Full-body pose estimation rig with tracked keypoints"
              className="pose-canvas-svg"
              id="pose-canvas-svg"
              role="img"
              viewBox="0 0 720 720"
            >
              <rect className="pose-canvas-background" height="720" width="720" />
              <g className="pose-callout">
                <path d="M388 156h120" />
                <text x="514" y="151">NODE HEAD</text>
                <text x="514" y="166">0.98 CONF</text>
                <path d="M278 334h-95" />
                <text x="69" y="330">NODE PELVIS</text>
                <text x="69" y="345">1.00 CONF</text>
              </g>
              <g
                className="pose-rig"
                transform={`translate(360 360) scale(${scale}) translate(-360 -360)`}
              >
                <path d="M360 163 360 230 360 365 339 493 333 595 M360 365 381 493 387 595 M360 230 305 267 274 358 258 386 M360 230 415 267 446 358 462 386" />
                <path d="M339 493 381 493" />
                <rect className="torso-bounds" height="150" width="122" x="299" y="218" />
                <path className="pose-head" d="M348 150h24" />
                {[
                  [348, 150], [354, 150], [360, 150], [366, 150], [372, 150],
                  [360, 163], [360, 230], [305, 267], [415, 267], [274, 358],
                  [446, 358], [258, 386], [462, 386], [360, 365], [339, 493],
                  [381, 493], [333, 595], [387, 595], [320, 236], [400, 236],
                  [300, 248], [420, 248],
                  [340, 162], [380, 162], [340, 185], [380, 185],
                  [330, 230], [390, 230], [320, 260], [400, 260],
                  [350, 290], [370, 290], [350, 330],
                ].map(([x, y]) => (
                  <circle className="pose-keypoint" cx={x} cy={y} key={`${x}-${y}`} r="4" />
                ))}
              </g>
              <g className="torso-label">
                <text textAnchor="middle" x="360" y="306">TARGET LAYER: TORSO</text>
                <text textAnchor="middle" x="360" y="321">(L1: ACTIVE)</text>
              </g>
              <g className="pose-metadata">
                <text x="16" y="645">■ VIEWPORT X: 1280px</text>
                <text x="16" y="663">■ VIEWPORT Y: 720px</text>
                <text x="16" y="681">■ POSE ID: D098A-Z</text>
              </g>
            </svg>
          </section>
        </div>

        <aside className="try-on-controls">
          <div className="try-on-control-heading">
            <h2>SYSTEM CONTROLS</h2>
            <span>CALIBRATION &amp; OUTPUT</span>
          </div>
          <label className="try-on-select">
            <span>FITTING MODEL</span>
            <select
              onChange={(event) => setFittingModel(event.target.value)}
              value={fittingModel}
            >
              <option value="silhouette_match">Silhouette Match</option>
              <option value="body_mesh">Body Mesh</option>
              <option value="affine_transform">Affine Transform</option>
            </select>
          </label>
          <label className="fit-scale-control">
            <span>SCALE MULTIPLIER</span>
            <input
              max="1.2"
              min="0.5"
              onChange={(event) => setScale(Number(event.target.value))}
              step="0.1"
              type="range"
              value={scale}
            />
            <span className="fit-scale-labels">
              <span>0.5x</span>
              <span>{scale.toFixed(1)}x</span>
              <span>1.2x</span>
            </span>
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
                  <small>SIZE: MEDIUM (EU 40)</small>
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
                  <small>SIZE: 32/32</small>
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
            <p>&gt; POSE TRACKER INITIALIZED...</p>
            <p>&gt; MAPPING KEYPOINTS [33/33] SUCCESS</p>
            <p>&gt; SPLICING VIRTUAL TEXTURES...</p>
            <p>&gt; READY FOR RENDER CANVAS</p>
          </div>
        </aside>
      </div>
    </section>
  );
}

export default VirtualTryOn;
