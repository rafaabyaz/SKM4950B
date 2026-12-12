import { useCallback, useEffect, useState } from "react";
import OutfitGenerator from "./OutfitGenerator.jsx";
import Recommendations from "./Recommendations.jsx";
import VirtualTryOn from "./VirtualTryOn.jsx";
import { apiFetch } from "../lib/api.js";

const navigation = [
  { id: "wardrobe", label: "Wardrobe" },
  { id: "stylist", label: "AI Stylist" },
  { id: "try-on", label: "Virtual Try-On" },
  { id: "recommendations", label: "Recommendations" },
];

const categories = [
  { id: "tops", label: "Tops" },
  { id: "bottoms", label: "Bottoms" },
  { id: "outerwear", label: "Outerwear" },
  { id: "footwear", label: "Footwear" },
];

const wardrobeCategories = [
  { id: "tops", label: "Tops" },
  { id: "bottoms", label: "Bottoms" },
  { id: "footwear", label: "Footwear" },
];

function Wardrobe({ onSignOut }) {
  const [activePage, setActivePage] = useState("wardrobe");
  const [tryOnSelection, setTryOnSelection] = useState({
    topId: "",
    bottomId: "",
  });
  const [items, setItems] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadCategory, setUploadCategory] = useState("tops");
  const [expandedCategory, setExpandedCategory] = useState(null);
  const [hideEmptyCategories, setHideEmptyCategories] = useState(false);
  const [sortAlphabetically, setSortAlphabetically] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");

  const loadItems = useCallback(async () => {
    const response = await apiFetch("/clothing-items/");
    if (!response.ok) {
      throw new Error(`Couldn't load wardrobe items (${response.status}).`);
    }
    const data = await response.json();
    setItems(data.items);
  }, []);

  useEffect(() => {
    let isCurrent = true;

    async function fetchItems() {
      try {
        const response = await apiFetch("/clothing-items/");
        if (!response.ok) {
          throw new Error(`Couldn't load wardrobe items (${response.status}).`);
        }
        const data = await response.json();
        if (isCurrent) {
          setItems(data.items);
        }
      } catch (loadError) {
        if (isCurrent) {
          setError(loadError.message);
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false);
        }
      }
    }

    fetchItems();
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    if (activePage === "wardrobe" && window.location.hash === "#wardrobe-upload") {
      document.getElementById("wardrobe-upload")?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activePage]);

  async function handleUpload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!selectedFile) {
      setError("Choose an image to add to your wardrobe.");
      return;
    }

    setIsUploading(true);
    setError("");
    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("category", uploadCategory);

    try {
      const response = await apiFetch("/upload-clothing/", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || `Upload failed (${response.status}).`);
      }
      await loadItems();
      setSelectedFile(null);
      form.reset();
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setIsUploading(false);
    }
  }

  async function handleDelete(item) {
    if (!window.confirm(`Delete "${item.filename}" from your wardrobe?`)) return;
    setError("");
    try {
      const response = await apiFetch(`/clothing-items/${item.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || `Delete failed (${response.status}).`);
      }
      await loadItems();
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  function renderDeleteButton(item) {
    return (
      <button
        aria-label={`Delete ${item.filename}`}
        className="wardrobe-delete-button"
        onClick={(event) => {
          event.stopPropagation();
          handleDelete(item);
        }}
        title="Delete"
        type="button"
      >
        ×
      </button>
    );
  }

  function setPage(page) {
    window.history.replaceState(null, "", window.location.pathname);
    setActivePage(page);
  }

  function renderPage() {
    if (activePage === "stylist") {
      return <OutfitGenerator items={items} isLoading={isLoading} />;
    }
    if (activePage === "try-on") {
      return (
        <VirtualTryOn
          items={items}
          initialTopId={tryOnSelection.topId}
          initialBottomId={tryOnSelection.bottomId}
        />
      );
    }
    if (activePage === "recommendations") {
      return (
        <Recommendations
          items={items}
          isLoading={isLoading}
          onTryOn={(topId, bottomId) => {
            setTryOnSelection({ topId: String(topId), bottomId: String(bottomId) });
            setPage("try-on");
          }}
        />
      );
    }

    return (
      <>
        <section className="wardrobe-page-heading" aria-labelledby="wardrobe-title">
          <div>
            <h1 id="wardrobe-title">Wardrobe Management</h1>
            <p>Inventory your collection to generate personalized AI style combinations.</p>
          </div>
          <div className="wardrobe-actions">
            <button
              aria-label={hideEmptyCategories ? "Show all categories" : "Filter empty categories"}
              aria-pressed={hideEmptyCategories}
              className="outline-button"
              onClick={() => setHideEmptyCategories((current) => !current)}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16">
                <path d="M2 3h12L9 8.5V13l-2 1V8.5L2 3Z" />
              </svg>
              FILTER
            </button>
            <button
              aria-label={sortAlphabetically ? "Sort by newest" : "Sort alphabetically"}
              aria-pressed={sortAlphabetically}
              className="outline-button"
              onClick={() => setSortAlphabetically((current) => !current)}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16">
                <path d="M3 3v10m0 0-2-2m2 2 2-2M8 4h6M8 8h4m-4 4h2" />
              </svg>
              SORT
            </button>
          </div>
        </section>

        <form
          className={`wardrobe-upload${isDragging ? " is-dragging" : ""}`}
          id="wardrobe-upload"
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setIsDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            const file = event.dataTransfer.files[0];
            if (file?.type.startsWith("image/")) {
              setSelectedFile(file);
            } else {
              setError("Drop an image file to add it to your wardrobe.");
            }
          }}
          onSubmit={handleUpload}
        >
          <label className="wardrobe-upload-prompt">
            <span className="upload-plus" aria-hidden="true">＋</span>
            <strong>{selectedFile ? selectedFile.name : "UPLOAD NEW ITEM"}</strong>
            <span>DRAG &amp; DROP OR BROWSE FILES</span>
            <input
              accept="image/*"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
              type="file"
            />
          </label>
          {selectedFile && (
            <div className="wardrobe-upload-actions">
              <label className="upload-category-select">
                <span className="visually-hidden">Clothing category</span>
                <select
                  onChange={(event) => setUploadCategory(event.target.value)}
                  value={uploadCategory}
                >
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="black-button" disabled={isUploading} type="submit">
                {isUploading ? "UPLOADING..." : "ADD TO WARDROBE"}
              </button>
            </div>
          )}
        </form>

        {error && <p className="wardrobe-error" role="alert">{error}</p>}

        {isLoading ? (
          <p className="page-status">Loading your wardrobe...</p>
        ) : (
          <div className="wardrobe-category-grid">
            {wardrobeCategories.filter((category) =>
              hideEmptyCategories
                ? items.some((item) =>
                    category.id === "tops"
                      ? item.category === "tops" || item.category === "outerwear"
                      : item.category === category.id,
                  )
                : true,
            ).map((category) => {
              const categoryItems = items
                .filter((item) =>
                  category.id === "tops"
                    ? item.category === "tops" || item.category === "outerwear"
                    : item.category === category.id,
                )
                .sort((first, second) =>
                  sortAlphabetically
                    ? first.filename.localeCompare(second.filename)
                    : new Date(second.created_at) - new Date(first.created_at),
                );
              const [featuredItem, ...otherItems] = categoryItems;
              const isExpanded = expandedCategory === category.id;

              return (
                <section
                  aria-labelledby={`category-${category.id}`}
                  className="wardrobe-category"
                  key={category.id}
                >
                  <div className="wardrobe-category-title">
                    <h2 id={`category-${category.id}`}>{category.label}</h2>
                    <span>{categoryItems.length} Items</span>
                  </div>
                  {featuredItem ? (
                    <>
                                            <div className="wardrobe-featured-wrap">
                        <button
                          aria-label={`Show ${featuredItem.filename}`}
                          className="wardrobe-featured-item"
                          onClick={() => setExpandedCategory(category.id)}
                          type="button"
                        >
                          <img alt={featuredItem.filename} src={featuredItem.image_url} />
                        </button>
                        {renderDeleteButton(featuredItem)}
                      </div>
                      <div className="wardrobe-thumbnails">
                        {otherItems.slice(0, 2).map((item) => (
                          <div className="wardrobe-thumbnail" key={item.id}>
                            <img alt={item.filename} src={item.image_url} />
                            {renderDeleteButton(item)}
                          </div>
                        ))}
                        {otherItems.length > 2 && (
                          <span className="wardrobe-more">
                            +{otherItems.length - 2}
                          </span>
                        )}
                      </div>
                      {isExpanded && otherItems.length > 2 && (
                        <div className="wardrobe-expanded-items">
                          {otherItems.slice(2).map((item) => (
                            <div className="wardrobe-expanded-item" key={item.id}>
                              <img alt="" src={item.image_url} />
                              <span>{item.filename}</span>
                              {renderDeleteButton(item)}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="wardrobe-category-empty">
                      No {category.label.toLowerCase()} yet
                    </div>
                  )}
                  <button
                    className="view-category-button"
                    onClick={() =>
                      setExpandedCategory(isExpanded ? null : category.id)
                    }
                    type="button"
                  >
                    {isExpanded ? "SHOW LESS" : `VIEW ALL ${category.label}`}
                  </button>
                </section>
              );
            })}
          </div>
        )}

        <section className="generate-prompt">
          <span className="generate-prompt-icon" aria-hidden="true">✧</span>
          <div>
            <h2>Ready for a new look?</h2>
            <p>You have enough items for StyleVIT to generate 50+ unique combinations.</p>
          </div>
          <button
            className="black-button"
            onClick={() => setPage("stylist")}
            type="button"
          >
            GENERATE OUTFITS
          </button>
        </section>
      </>
    );
  }

  return (
    <main
      className={`dashboard-shell${activePage === "wardrobe" ? " wardrobe-dashboard-shell" : activePage === "try-on" ? " try-on-dashboard-shell" : activePage === "recommendations" ? " recommendations-dashboard-shell" : ""}`}
    >
      <header
        className={`dashboard-header${activePage === "wardrobe" ? " wardrobe-dashboard-header" : activePage === "try-on" ? " try-on-dashboard-header" : activePage === "recommendations" ? " recommendations-dashboard-header" : ""}`}
      >
        <button
          aria-label="StyleViT home"
          className="wordmark"
          onClick={() => setPage("wardrobe")}
          type="button"
        >
          StyleViT
        </button>
        <nav aria-label="Main navigation" className="dashboard-nav">
          {navigation.map((item) => (
            <button
              aria-current={activePage === item.id ? "page" : undefined}
              className={`dashboard-nav-link${activePage === item.id ? " active" : ""}`}
              key={item.id}
              onClick={() => setPage(item.id)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="dashboard-header-actions">
          <a
            className="outline-button"
            href="#wardrobe-upload"
            onClick={(event) => {
              if (activePage !== "wardrobe") {
                event.preventDefault();
                window.history.replaceState(null, "", "#wardrobe-upload");
                setActivePage("wardrobe");
              }
            }}
          >
            UPLOAD
          </a>
                    <button
            className="outline-button dashboard-signout-button"
            onClick={onSignOut}
            type="button"
          >
            SIGN OUT
          </button>
        </div>
      </header>

      <div
        className={`dashboard-content${activePage === "wardrobe" ? " wardrobe-dashboard-content" : activePage === "stylist" ? " ai-dashboard-content" : activePage === "try-on" ? " try-on-dashboard-content" : activePage === "recommendations" ? " recommendations-dashboard-content" : ""}`}
      >
        {renderPage()}
      </div>

      <footer
        className={`dashboard-footer${activePage === "wardrobe" ? " wardrobe-dashboard-footer" : activePage === "try-on" ? " try-on-dashboard-footer" : activePage === "recommendations" ? " recommendations-dashboard-footer" : ""}`}
      >
        <strong>StyleViT</strong>
        <div>
          {activePage === "wardrobe" ? (
            <>
              <a href="#privacy">PRIVACY POLICY</a>
              <a href="#terms">TERMS OF SERVICE</a>
              <a href="http://127.0.0.1:8000/docs" target="_blank" rel="noreferrer">
                API DOCS
              </a>
              <a href="mailto:support@stylevit.local">SUPPORT</a>
            </>
          ) : activePage === "stylist" ||
          activePage === "try-on" ||
          activePage === "recommendations" ? (
            <>
              <a href="#privacy">PRIVACY POLICY</a>
              <a href="#terms">TERMS OF SERVICE</a>
              <a href="http://127.0.0.1:8000/docs" target="_blank" rel="noreferrer">
                API DOCS
              </a>
              <a href="mailto:support@stylevit.local">SUPPORT</a>
            </>
          ) : (
            <>
              <a href="#privacy">PRIVACY POLICY</a>
              <a href="#terms">TERMS OF SERVICE</a>
              <a href="#rss">RSS FEED</a>
              <a href="mailto:support@stylevit.local">CONTACT</a>
            </>
          )}
        </div>
        <span>
          {activePage === "wardrobe" ||
          activePage === "stylist" ||
          activePage === "try-on" ||
          activePage === "recommendations"
            ? "© 2026 STYLEVIT AI SYSTEM. ALL RIGHTS RESERVED."
            : "© 2026 StyleVIT AI Systems. All rights reserved."}
        </span>
      </footer>
    </main>
  );
}

export default Wardrobe;
