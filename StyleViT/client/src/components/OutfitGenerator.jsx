import { useState } from "react";

import { apiFetch } from "../lib/api.js";

const occasions = [
  { id: "casual", label: "Casual" },
  { id: "formal", label: "Formal" },
  { id: "sports", label: "Sports" },
];

function OutfitGenerator({ items, isLoading }) {
  const [occasion, setOccasion] = useState("casual");
  const [recommendation, setRecommendation] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  const tops = items.filter((item) => item.category === "tops");
  const bottoms = items.filter((item) => item.category === "bottoms");
  const possiblePairs = tops.length * bottoms.length;

  async function handleGenerate() {
    if (!possiblePairs) {
      setError("Add at least one top and one bottom to generate a pairing.");
      return;
    }

    setIsGenerating(true);
    setError("");
    setRecommendation(null);

    try {
      const candidates = [];
      for (const top of tops) {
        for (const bottom of bottoms) {
          candidates.push([top, bottom]);
          if (candidates.length === 4) break;
        }
        if (candidates.length === 4) break;
      }

      const scoredCandidates = [];
      for (const [top, bottom] of candidates) {
        const response = await apiFetch("/outfit-compatibility/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ top_id: top.id, bottom_id: bottom.id }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(
            data.detail || `Couldn't generate outfit (${response.status}).`,
          );
        }
        scoredCandidates.push({ ...data, top, bottom });
      }

      scoredCandidates.sort(
        (first, second) =>
          second.compatibility_percentage - first.compatibility_percentage,
      );
      setRecommendation(scoredCandidates[0]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <section aria-labelledby="ai-stylist-title" className="ai-stylist-page">
      <div className="ai-page-title">
        <h1 id="ai-stylist-title">AI INTELLIGENCE</h1>
        <p>
          SYSTEM V.2.4 <span>|</span> ENGINE_STATUS: OPERATIONAL{" "}
          <span>|</span> SELECT PARAMETERS TO INITIATE OUTFIT GENERATION.
        </p>
      </div>

      <div className="ai-stylist-layout">
        <div className="ai-main-panel">
          <h2 className="dashboard-section-title">OCCASION SELECTION</h2>
          <div aria-label="Choose an occasion" className="occasion-grid" role="group">
            {occasions.map((option) => (
              <button
                aria-pressed={occasion === option.id}
                className={`occasion-card${occasion === option.id ? " selected" : ""}`}
                key={option.id}
                onClick={() => setOccasion(option.id)}
                type="button"
              >
                <svg
                  aria-hidden="true"
                  className={`occasion-illustration occasion-illustration-${option.id}`}
                  viewBox="0 0 100 100"
                >
                  <rect className="occasion-illustration-frame" height="80" width="80" x="10" y="10" />
                  {option.id === "casual" && (
                    <path d="m33 31 12-6 5 4 5-4 12 6 8 9-7 5-5-6v27H37V39l-5 6-7-5 8-9Zm12-6c1 8 9 8 10 0m-18 24h26m-25 8h24m-22 8h20m-23-23-4 15 5 1m27-16 4 15-5 1" />
                  )}
                  {option.id === "formal" && (
                    <path d="m34 28 12-5 4 5 5-5 12 5 8 13-7 4-5-8v35H38V37l-5 8-7-4 8-13Zm12-5 4 12 5-12m-5 12-5 6 5 5 5-5-5-6m-13 15h26m-25 8h24m-22 8h20m4-23 6 1m-6 5 6 1" />
                  )}
                  {option.id === "sports" && (
                    <path d="m35 28 12-5 3 5 4-5 12 5 9 12-7 6-6-8v35H38V38l-6 8-7-6 10-12Zm12-5 3 13 4-13m-4 13-5 6 5 5 5-5-5-6m-12 7 7 4m17-4-7 4m-16 9h7m11 0h7m-25 7h7m11 0h7" />
                  )}
                </svg>
                <strong>{option.label}</strong>
                {occasion === option.id && (
                  <span aria-hidden="true" className="occasion-check">✓</span>
                )}
              </button>
            ))}
          </div>

          <div className="ai-action-area">
            <button
              className="black-button ai-generate-button"
              disabled={isLoading || isGenerating || !possiblePairs}
              onClick={handleGenerate}
              type="button"
            >
              {isGenerating
                ? "SCANNING WARDROBE..."
                : "GENERATE RECOMMENDATIONS"}
              <span aria-hidden="true">⚡</span>
            </button>
            <p>
              {error ||
                (recommendation
                  ? `PAIRING FOUND FOR ${occasion.toUpperCase()}`
                  : "READY TO PROCESS | EST. COMPUTE TIME: 1.2S")}
            </p>
          </div>

          {recommendation && (
            <article className="ai-result-card" aria-live="polite">
              <div className="ai-result-images">
                <img alt={recommendation.top.filename} src={recommendation.top.image_url} />
                <span aria-hidden="true">＋</span>
                <img alt={recommendation.bottom.filename} src={recommendation.bottom.image_url} />
              </div>
              <div className="ai-result-copy">
                <span>BEST VISUAL MATCH · {occasion.toUpperCase()}</span>
                <h3>{recommendation.recommendation}</h3>
                <p>
                  {recommendation.top.filename} + {recommendation.bottom.filename}
                </p>
                <strong>
                  {recommendation.compatibility_percentage.toFixed(1)}%
                  <small> VISUAL SIMILARITY</small>
                </strong>
                <small>
                  ViT-B/16 similarity is a visual signal, not a learned
                  occasion-specific style judgment.
                </small>
              </div>
            </article>
          )}
        </div>

        <aside className="ai-system-panel">
          {recommendation ? (
            <div className="ai-recommended-status">
              <span>RECOMMENDED FOR {occasion.toUpperCase()}</span>
              <div className="ai-status-rule" />
              <strong>{recommendation.recommendation}</strong>
              <span>
                {recommendation.compatibility_percentage.toFixed(1)}% VISUAL
                SIMILARITY
              </span>
            </div>
          ) : (
            <div className="ai-recommended-status">
              <span>RECOMMENDED FOR TODAY</span>
              <div className="ai-status-rule" />
              <span>SCANNING WARDROBE ASSETS...</span>
              <div
                className={`ai-scan-bar${isGenerating ? " scanning" : ""}`}
                role="progressbar"
                aria-label="Wardrobe scan progress"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={isGenerating ? "90" : "75"}
              >
                <span />
              </div>
            </div>
          )}

          <h2 className="dashboard-section-title">SYSTEM DASHBOARD</h2>
          <div className="system-status-card">
            <svg aria-hidden="true" className="system-status-icon" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="3.5" />
              <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
            </svg>
            <div>
              <span>CURRENT CLIMATE</span>
              <strong>18°C | SUNNY</strong>
            </div>
            <svg aria-hidden="true" className="system-status-trailing-icon" viewBox="0 0 24 24">
              <path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z" />
              <path d="M12 7v10" />
            </svg>
          </div>
          <div className="system-status-card">
            <svg aria-hidden="true" className="system-status-icon" viewBox="0 0 24 24">
              <path d="m8 5 4-2 4 2 5 5-3 2-3-3v10H9V9l-3 3-3-2 5-5Z" />
            </svg>
            <div>
              <span>WARDROBE HEALTH</span>
              <strong>OPTIMAL (84%)</strong>
            </div>
            <svg aria-hidden="true" className="system-status-trailing-icon" viewBox="0 0 24 24">
              <rect height="15" rx="1" width="10" x="7" y="6" />
              <path d="M10 3h4m-2 7v5" />
            </svg>
          </div>
          <div className="system-status-card">
            <svg aria-hidden="true" className="system-status-icon" viewBox="0 0 24 24">
              <circle cx="12" cy="7" r="3" />
              <path d="M5 20v-2a7 7 0 0 1 14 0v2H5Z" />
            </svg>
            <div>
              <span>STYLE PREFERENCE</span>
              <strong>MINIMALIST</strong>
            </div>
            <svg aria-hidden="true" className="system-status-trailing-icon" viewBox="0 0 24 24">
              <path d="m15 3 1.6 4.4L21 9l-4.4 1.6L15 15l-1.6-4.4L9 9l4.4-1.6L15 3Zm-8 10 1.2 3.3L11.5 17l-3.3 1.2L7 21.5l-1.2-3.3L2.5 17l3.3-.7L7 13Z" />
            </svg>
          </div>
          <p className="ai-engine-status">
            <span /> STYLE ENGINE: ACTIVE
          </p>
        </aside>
      </div>
    </section>
  );
}

export default OutfitGenerator;
