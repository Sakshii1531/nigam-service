import BannerManager from "../../components/super-admin/home/BannerManager";
import ServiceTilesEditor from "../../components/super-admin/home/ServiceTilesEditor";
import BrandCardsEditor from "../../components/super-admin/home/BrandCardsEditor";
import HomeLayoutEditor from "../../components/super-admin/home/HomeLayoutEditor";
import ServiceGroupSelect from "../../components/super-admin/home/ServiceGroupSelect";
import { groupIdToTarget, targetToGroupId } from "../../components/super-admin/home/serviceGroupTarget";
import { apiRequest, resolveMediaUrl } from "../../lib/apiClient";
import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Sidebar from "../../components/super-admin/Sidebar";
import Topbar from "../../components/super-admin/Topbar";
import {
  Plus,
  Trash2,
  Edit2,
  RotateCcw,
  Sparkles,
  LayoutGrid,
  ArrowUp,
  ArrowDown,
  Eye,
  Film,
} from "lucide-react";

// Default static banners imported in Dashboard.jsx

// Brand images
import { uploadImage, uploadMedia, isImageUrl, isVideoUrl } from "../../lib/uploadImage";

// Stories assets

// Default static service images

const DEFAULT_CATEGORIES = [
  { name: "For You", icon: "sparkles", isForYou: true },
  { name: "AC", icon: "ac", service: "AC Repair" },
  { name: "Washing Machine", icon: "washing", service: "Washing Machine" },
  { name: "Refrigerator", icon: "fridge", isFridge: true },
  { name: "TV", icon: "tv", service: "Smart TV Service & Repair" },
  {
    name: "RO Water Purifier",
    icon: "ro",
    service: "Water Purifier RO Service",
  },
  { name: "Geyser", icon: "geyser", service: "Geyser Service & Repair" },
  { name: "More", icon: "more", isMore: true },
];

const AVAILABLE_ICONS = [
  { id: "sparkles", label: "For You" },
  { id: "ac", label: "AC Unit" },
  { id: "washing", label: "Washing Machine" },
  { id: "fridge", label: "Refrigerator" },
  { id: "tv", label: "Television" },
  { id: "ro", label: "Water Purifier" },
  { id: "geyser", label: "Geyser" },
  { id: "microwave", label: "Microwave" },
  { id: "chimney", label: "Chimney" },
  { id: "laptop", label: "Laptop/PC" },
  { id: "mobile", label: "Mobile" },
  { id: "electric", label: "Electrician" },
  { id: "plumbing", label: "Plumber" },
  { id: "cleaning", label: "Cleaning" },
  { id: "painting", label: "Painter" },
  { id: "sofa", label: "Sofa/Furniture" },
  { id: "pest", label: "Pest Control" },
  { id: "car", label: "Car Service" },
  { id: "gardening", label: "Gardening" },
  { id: "carpenter", label: "Carpenter" },
  { id: "appliance", label: "Appliance" },
  { id: "wrench", label: "General Repair" },
  { id: "shield", label: "Warranty" },
  { id: "tag", label: "Offers" },
  { id: "clock", label: "Fast Service" },
  { id: "truck", label: "Delivery" },
  { id: "more", label: "More" },
];

const CategoryVectorIcon = ({
  iconKey,
  className = "w-6 h-6 text-[#0D47A1]",
}) => {
  const k = (iconKey || "").toLowerCase();
  if (k === "ac") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="2" y="6" width="20" height="8" rx="2" />
        <line x1="6" y1="14" x2="18" y2="14" />
        <path d="M7 17l1.5 2" />
        <path d="M12 17v2" />
        <path d="M17 17l-1.5 2" />
        <circle cx="18" cy="10" r="1" fill="currentColor" />
      </svg>
    );
  }
  if (k === "washing") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <circle cx="12" cy="13" r="4" />
        <circle cx="12" cy="7" r="1" />
      </svg>
    );
  }
  if (k === "fridge") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="5" y="2" width="14" height="20" rx="2" />
        <line x1="5" y1="10" x2="19" y2="10" />
        <line x1="9" y1="6" x2="9" y2="8" />
        <line x1="9" y1="13" x2="9" y2="17" />
      </svg>
    );
  }
  if (k === "tv") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8" />
        <path d="M12 17v4" />
      </svg>
    );
  }
  if (k === "ro" || k === "water") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M12 22a7 7 0 0 0 7-7c0-4.3-7-13-7-13S5 10.7 5 15a7 7 0 0 0 7 7z" />
      </svg>
    );
  }
  if (k === "geyser") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="6" y="2" width="12" height="16" rx="3" />
        <path d="M9 22v-4" />
        <path d="M15 22v-4" />
        <circle cx="12" cy="10" r="2" />
      </svg>
    );
  }
  if (k === "sparkles") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275Z" />
      </svg>
    );
  }
  if (k === "microwave") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M15 5v14" />
        <circle cx="18" cy="9" r="1" fill="currentColor" />
        <circle cx="18" cy="13" r="1" fill="currentColor" />
        <path d="M6 12h5" />
      </svg>
    );
  }
  if (k === "chimney") {
    // Kitchen range hood - clean trapezoid shape
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="5" y="2" width="14" height="6" rx="1" />
        <path d="M3 8h18l-2 13H5L3 8z" />
      </svg>
    );
  }
  if (k === "laptop") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="4" y="5" width="16" height="10" rx="2" />
        <path d="M2 19h20" />
      </svg>
    );
  }
  if (k === "mobile") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="6" y="3" width="12" height="18" rx="2" />
        <line x1="11" y1="18" x2="13" y2="18" />
      </svg>
    );
  }
  if (k === "electric") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    );
  }
  if (k === "plumbing") {
    // Clean water faucet / tap
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M9 5h6v3H9z" />
        <path d="M9 8a6 6 0 0 0 6 0" />
        <path d="M12 8v6" />
        <path d="M10 14h4" />
        <circle cx="12" cy="17" r="1" fill="currentColor" />
      </svg>
    );
  }
  if (k === "cleaning") {
    // Broom - diagonal stick with bristles
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M17 3 7 13" />
        <path d="M5 21c0-3 2-6 5-8l5-5-3-3-7 7c-2 3-1 9 0 9z" />
      </svg>
    );
  }
  if (k === "painting") {
    // Paint roller - recognizable roller tool
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="3" y="5" width="12" height="7" rx="2" />
        <path d="M15 8h3a2 2 0 0 1 0 4h-3" />
        <path d="M9 12v7" />
        <rect x="6" y="18" width="6" height="3" rx="1" />
      </svg>
    );
  }
  if (k === "sofa") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3" />
        <path d="M2 11v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
        <path d="M4 18v2" />
        <path d="M20 18v2" />
      </svg>
    );
  }
  if (k === "pest") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="8" y="9" width="8" height="10" rx="4" />
        <path d="M6 13h12" />
        <path d="M4 9l4 3" />
        <path d="M20 9l-4 3" />
        <path d="M4 17l4-2" />
        <path d="M20 17l-4-2" />
      </svg>
    );
  }
  if (k === "car") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M5 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z" />
        <path d="M15 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z" />
        <path d="M5 9l2-4h10l2 4v8H5V9Z" />
      </svg>
    );
  }
  if (k === "gardening") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M12 22v-9" />
        <path d="M12 13C7 13 4 8 4 3c5 0 10 3 10 8" />
        <path d="M12 17c4 0 7-3 7-7-4 0-7 2-7 7" />
      </svg>
    );
  }
  if (k === "carpenter") {
    // Hammer - clean minimal shape
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="m2 22 8-8" />
        <path d="m13 7 4-4" />
        <path d="M10 14 4 8l6-6 6 6-6 6z" />
        <path d="m17 3 4 4-4-4z" />
      </svg>
    );
  }
  if (k === "appliance") {
    // Electrical plug - clean Lucide-style
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M12 22v-5" />
        <path d="M9 8V2" />
        <path d="M15 8V2" />
        <path d="M18 8H6" />
        <path d="M6 8a6 6 0 0 0 6 6 6 6 0 0 0 6-6" />
      </svg>
    );
  }
  if (k === "wrench") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    );
  }
  if (k === "shield") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    );
  }
  if (k === "tag") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <path d="M12 2H2v10l11.29 11.29a1 1 0 0 0 1.41 0l7-7a1 1 0 0 0 0-1.41L12 2z" />
        <circle cx="7" cy="7" r="1.5" />
      </svg>
    );
  }
  if (k === "clock") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  }
  if (k === "truck") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}>
        <rect x="1" y="3" width="15" height="13" rx="2" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
    </svg>
  );
};

// The API stores imageUrl/segment; this screen has always spoken image/title.
// ── Home-tile storage ─────────────────────────────────────────────────────────
// Same approach as the service-page editors: the five tile lists were written
// against synchronous localStorage across ~25 sites, so the storage layer is
// swapped rather than each editor rewritten. Every list maps onto one
// `placement` of /cms/home-tiles, which the customer app reads directly.
const TILE_PLACEMENTS = {
  categories: "category",
};

const tileCache = {};

// Each list has its own field names; these translate to and from the shared
// HomeTile shape so the editors keep working unchanged.
const TILE_ADAPTERS = {
  categories: {
    toApi: (t) => ({ title: t.name, icon: t.icon, service: t.service }),
    fromApi: (t) => ({
      id: t.id,
      name: t.title,
      icon: t.icon,
      service: t.service,
    }),
  },
};

async function hydrateTiles() {
  try {
    const rows = await apiRequest("/cms/home-tiles/admin", { auth: true });
    for (const [key, placement] of Object.entries(TILE_PLACEMENTS)) {
      const items = (Array.isArray(rows) ? rows : [])
        .filter((t) => t.placement === placement)
        .map(TILE_ADAPTERS[key].fromApi);

      // Keep the last tile per name (highest sortOrder = most recently written).
      // If duplicates exist (from a failed PUT that fell back to POST), auto-clean the stale ones.
      const byName = new Map();
      const staleIds = [];
      for (const item of items) {
        const identifier = (item.name || item.title || "").trim().toLowerCase();
        if (!identifier) continue;
        if (byName.has(identifier)) {
          // Keep whichever has the higher sortOrder; discard the other
          const existing = byName.get(identifier);
          if (item.id && existing.id) {
            staleIds.push(existing.id); // delete the older duplicate
            byName.set(identifier, item);
          }
        } else {
          byName.set(identifier, item);
        }
      }

      const uniqueItems = [
        ...byName.values(),
        ...items.filter((i) => !(i.name || i.title)),
      ];
      tileCache[key] = uniqueItems;

      // Fire-and-forget cleanup of stale duplicate tiles in the DB
      for (const staleId of staleIds) {
        if (!String(staleId).match(/^\d+$/)) {
          apiRequest(`/cms/home-tiles/${staleId}`, {
            method: "DELETE",
            auth: true,
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn("Could not load home tiles:", err.message);
  }
}

function readTiles(key) {
  return tileCache[key]?.length ? JSON.stringify(tileCache[key]) : null;
}

/**
 * Diffs the incoming list against the cache and issues only the calls that
 * changed — a full delete-and-recreate would churn ids the customer app uses
 * as React keys.
 */
async function writeTiles(key, list) {
  const previous = tileCache[key] || [];
  const placement = TILE_PLACEMENTS[key];
  const { toApi, fromApi } = TILE_ADAPTERS[key];

  const updatedList = [];
  try {
    for (const [i, tile] of list.entries()) {
      const body = { ...toApi(tile), placement, sortOrder: i };

      // Prefer tile.id directly (preserved in state after edit) so we always PUT
      // the correct DB document without relying on stale cache name-matching.
      const directId =
        tile.id && !String(tile.id).match(/^\d+$/) ? String(tile.id) : null;
      const cacheMatch = previous.find(
        (p) =>
          (p.id && tile.id && String(p.id) === String(tile.id)) ||
          (p.name &&
            tile.name &&
            p.name.trim().toLowerCase() === tile.name.trim().toLowerCase()) ||
          (p.title &&
            tile.title &&
            p.title.trim().toLowerCase() === tile.title.trim().toLowerCase()),
      );
      const targetId =
        directId ||
        (cacheMatch?.id && !String(cacheMatch.id).match(/^\d+$/)
          ? String(cacheMatch.id)
          : null);

      if (targetId) {
        const updated = await apiRequest(`/cms/home-tiles/${targetId}`, {
          method: "PUT",
          auth: true,
          body,
        });
        updatedList.push(fromApi(updated));
      } else {
        const created = await apiRequest("/cms/home-tiles", {
          method: "POST",
          auth: true,
          body,
        });
        updatedList.push(fromApi(created));
      }
    }

    const goneTiles = previous.filter(
      (prev) =>
        prev.id &&
        !String(prev.id).match(/^\d+$/) &&
        !list.some(
          (t) =>
            (t.id && String(t.id) === String(prev.id)) ||
            (t.name &&
              prev.name &&
              t.name.trim().toLowerCase() === prev.name.trim().toLowerCase()) ||
            (t.title &&
              prev.title &&
              t.title.trim().toLowerCase() === prev.title.trim().toLowerCase()),
        ),
    );

    for (const gone of goneTiles) {
      await apiRequest(`/cms/home-tiles/${gone.id}`, {
        method: "DELETE",
        auth: true,
      });
    }
  } catch (err) {
    console.warn(`Could not save ${key}:`, err.message);
    throw err;
  }

  tileCache[key] = updatedList;
  return updatedList;
}

function toLocalDateTimeInput(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function shapeStory(s) {
  const rawCover = s.mediaUrl || s.slides?.[0]?.image || "";
  const coverUrl = resolveMediaUrl(rawCover);
  const coverType = s.mediaType || (isVideoUrl(rawCover, s.slides?.[0]?.mediaType) ? "video" : "image");
  return {
    id: s.id,
    title: s.title,
    type: s.type,
    image: coverUrl,
    mediaType: coverType,
    slides: (s.slides || []).map((sl, i) => ({
      id: i + 1,
      ...sl,
      image: resolveMediaUrl(sl.image),
      mediaType: sl.mediaType || (isVideoUrl(sl.image) ? "video" : "image"),
    })),
    groupId: targetToGroupId(s.target),
    clicks: s.clicks ?? 0,
    sortOrder: s.sortOrder ?? 0,
    startsAt: s.startsAt || null,
    endsAt: s.endsAt || null,
    status: s.status || "Active",
  };
}



// The three banner strips of the customer home screen that live in the Banners tab.
const BANNER_SETS = [
  { id: "non-warranty", label: "Regular banners", blurb: "The main sliding banners under the category bar, shown when the customer is not in warranty mode." },
  { id: "warranty", label: "Warranty banners", blurb: "The main sliding banners shown instead when the customer switches to In-Warranty mode." },
  { id: "warranty-offers", label: "Warranty offer strip (mobile)", blurb: "The warranty strip under the categories on phones (for example the Warranty Tracker banner). Leave it empty to show the built-in pictures." },
];

const CustomerAppCustomization = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const requestedTab = new URLSearchParams(location.search).get("tab");
  const activeSubSection = ["layout", "categories", "banners", "brands", "mostbooked", "applianceservices", "stories"].includes(requestedTab)
    ? requestedTab
    : "categories";
  const [successMessage, setSuccessMessage] = useState("");

  // Stories State
  const [storiesList, setStoriesList] = useState([]);
  const [showStoryModal, setShowStoryModal] = useState(false);
  const [isEditingStory, setIsEditingStory] = useState(false);
  const [editStoryIndex, setEditStoryIndex] = useState(-1);
  const [storyForm, setStoryForm] = useState({
    title: "",
    image: "",
    mediaType: "image",
    groupId: "",
    type: "Customer Help Slider",
    status: "Active",
    startsAt: "",
    endsAt: "",
    sortOrder: 0,
  });
  const [storySlides, setStorySlides] = useState([]);
  const [storyToDelete, setStoryToDelete] = useState(null);
  const [storyUploading, setStoryUploading] = useState(false);

  // Category State
  const [categories, setCategories] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editIndex, setEditIndex] = useState(-1);
  const [iconMode, setIconMode] = useState("preset"); // 'preset' | 'upload'
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [categoryForm, setCategoryForm] = useState({
    name: "",
    icon: "ac",
    isForYou: false,
    isMore: false,
    isFridge: false,
  });

  // Which banner set the Banners tab is showing.
  const [bannerSet, setBannerSet] = useState("non-warranty");

  useEffect(() => {
    (async () => {
      await hydrateTiles();

      // Load Categories
      const savedCats = readTiles("categories");
      if (savedCats) {
        const parsed = JSON.parse(savedCats);
        const uniqueCats = [];
        const seenNames = new Set();
        for (const cat of parsed) {
          const norm = (cat.name || "").trim().toLowerCase();
          if (norm && !seenNames.has(norm)) {
            seenNames.add(norm);
            uniqueCats.push(cat);
          }
        }
        setCategories(uniqueCats);
        if (uniqueCats.length !== parsed.length) {
          writeTiles("categories", uniqueCats);
        }
      } else {
        setCategories(DEFAULT_CATEGORIES);
        writeTiles("categories", DEFAULT_CATEGORIES);
      }

    })();

    // Stories are server-side content the customer app reads from the same
    // endpoint — /admin so Scheduled ones are visible here too.
    (async () => {
      try {
        const data = await apiRequest("/cms/stories/admin", { auth: true });
        setStoriesList((data || []).map(shapeStory));
      } catch (err) {
        console.warn("Could not load stories:", err.message);
      }
    })();
  }, []);

  const showToast = (msg) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(""), 3000);
  };

  const detectIconFromName = (name) => {
    const norm = (name || "").toLowerCase().trim();
    if (!norm) return null;
    if (
      norm.includes("microwave") ||
      norm.includes("oven") ||
      norm.includes("micro")
    )
      return "microwave";
    if (norm.includes("chimney") || norm.includes("exhaust")) return "chimney";
    if (
      norm.includes("laptop") ||
      norm.includes("computer") ||
      norm.includes("pc")
    )
      return "laptop";
    if (
      norm.includes("mobile") ||
      norm.includes("phone") ||
      norm.includes("tablet")
    )
      return "mobile";
    if (
      norm.includes("electric") ||
      norm.includes("wire") ||
      norm.includes("mcb") ||
      norm.includes("switch")
    )
      return "electric";
    if (
      norm.includes("plumb") ||
      norm.includes("pipe") ||
      norm.includes("tap") ||
      norm.includes("leak")
    )
      return "plumbing";
    if (
      norm.includes("clean") ||
      norm.includes("sweep") ||
      norm.includes("wash home")
    )
      return "cleaning";
    if (
      norm.includes("paint") ||
      norm.includes("wall") ||
      norm.includes("color")
    )
      return "painting";
    if (
      norm.includes("sofa") ||
      norm.includes("couch") ||
      norm.includes("furnit")
    )
      return "sofa";
    if (
      norm.includes("pest") ||
      norm.includes("bug") ||
      norm.includes("termite")
    )
      return "pest";
    if (
      norm.includes("car") ||
      norm.includes("vehicle") ||
      norm.includes("auto")
    )
      return "car";
    if (
      norm.includes("garden") ||
      norm.includes("plant") ||
      norm.includes("lawn")
    )
      return "gardening";
    if (
      norm.includes("carpent") ||
      norm.includes("wood") ||
      norm.includes("furniture repair")
    )
      return "carpenter";
    if (norm.includes("appliance") || norm.includes("plug")) return "appliance";
    if (
      norm.includes("ac") ||
      norm.includes("air condition") ||
      norm.includes("cool")
    )
      return "ac";
    if (
      norm.includes("wash") ||
      norm.includes("machine") ||
      norm.includes("laundry")
    )
      return "washing";
    if (norm.includes("fridge") || norm.includes("refriger")) return "fridge";
    if (
      norm.includes("tv") ||
      norm.includes("televis") ||
      norm.includes("screen")
    )
      return "tv";
    if (norm.includes("ro") || norm.includes("purif") || norm.includes("water"))
      return "ro";
    if (
      norm.includes("geyser") ||
      norm.includes("heater") ||
      norm.includes("boiler")
    )
      return "geyser";
    if (norm.includes("sparkle") || norm.includes("for you")) return "sparkles";
    if (norm.includes("repair") || norm.includes("fix")) return "wrench";
    if (norm.includes("warrant") || norm.includes("shield")) return "shield";
    if (
      norm.includes("offer") ||
      norm.includes("discount") ||
      norm.includes("tag")
    )
      return "tag";
    if (
      norm.includes("fast") ||
      norm.includes("express") ||
      norm.includes("clock")
    )
      return "clock";
    if (norm.includes("deliver") || norm.includes("truck")) return "truck";
    if (norm.includes("more")) return "more";
    return null;
  };

  // --- Category Handlers ---
  const handleCategoryFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      uploadImage(file)
        .then((url) => {
        setIconMode("upload");
        setCategoryForm((prev) => ({ ...prev, icon: url }));
        })
        .catch((err) => showToast(err.message || "Image upload failed."));
    }
  };

  const handleOpenAddCategory = () => {
    setIsEditing(false);
    setIconMode("preset");
    setShowIconPicker(false);
    setCategoryForm({ name: "", icon: "ac", isForYou: false, isMore: false, isFridge: false });
    setShowAddModal(true);
  };

  const handleOpenEditCategory = (index) => {
    setIsEditing(true);
    setEditIndex(index);
    setShowIconPicker(false);
    const cat = categories[index];
    setIconMode(
      isImageUrl(cat.icon) ? "upload" : "preset",
    );

    // Booking content for a category (brands, notes, services, prices) lives
    // in the Master Catalogue; a chip here is just its name, icon and flags.
    setCategoryForm({
      name: cat.name,
      icon: cat.icon || "",
      isForYou: !!cat.isForYou,
      isMore: !!cat.isMore,
      isFridge: !!cat.isFridge,
    });
    setShowAddModal(true);
  };

  const handleDeleteCategory = (index) => {
    const catName = categories[index].name;
    if (window.confirm(`Are you sure you want to delete "${catName}"?`)) {
      const updated = categories.filter((_, i) => i !== index);
      setCategories(updated);
      writeTiles("categories", updated);

      showToast("Category deleted successfully.");
    }
  };

  const handleSaveCategory = (e) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;

    let updated = [...categories];
    const newCat = {
      id: isEditing ? categories[editIndex]?.id : undefined,
      name: categoryForm.name,
      icon: categoryForm.icon,
      isForYou: categoryForm.isForYou || undefined,
      isMore: categoryForm.isMore || undefined,
      isFridge: categoryForm.isFridge || undefined,
    };

    if (isEditing) {
      updated[editIndex] = newCat;
    } else {
      updated.push(newCat);
    }

    setCategories(updated);
    writeTiles("categories", updated);

    setShowAddModal(false);
    showToast("Category saved successfully.");
  };

  const handleResetCategories = () => {
    if (
      window.confirm(
        "Reset categories to default customer app dashboard options?",
      )
    ) {
      setCategories(DEFAULT_CATEGORIES);
      writeTiles("categories", DEFAULT_CATEGORIES);
      showToast("Restored default categories.");
    }
  };

  // --- Brands Handlers ---
  // --- Stories Handlers ---
  const handleStoryFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStoryUploading(true);
    uploadMedia(file)
      .then(({ url, mediaType }) => {
        setStoryForm((prev) => ({ ...prev, image: url, mediaType }));
      })
      .catch((err) => showToast(err.message || "Media upload failed."))
      .finally(() => setStoryUploading(false));
  };

  const handleOpenAddStory = () => {
    setIsEditingStory(false);
    setStoryForm({
      title: "",
      image: "",
      mediaType: "image",
      groupId: "",
      type: "Customer Help Slider",
      status: "Active",
      startsAt: "",
      endsAt: "",
      sortOrder: storiesList.length,
    });
    setStorySlides([
      { id: Date.now() + 1, image: "", mediaType: "image", caption: "", subCaption: "" },
    ]);
    setShowStoryModal(true);
  };

  const handleOpenEditStory = (index) => {
    setIsEditingStory(true);
    setEditStoryIndex(index);
    const story = storiesList[index];
    setStoryForm({
      title: story.title || "",
      image: story.image || "",
      mediaType: story.mediaType || (isVideoUrl(story.image) ? "video" : "image"),
      groupId: story.groupId || "",
      type: story.type || "Customer Help Slider",
      status: story.status || "Active",
      startsAt: toLocalDateTimeInput(story.startsAt),
      endsAt: toLocalDateTimeInput(story.endsAt),
      sortOrder: story.sortOrder ?? index,
    });

    const slides = (story.slides || []).map((slide) => ({
      id: slide.id || Math.random() + Math.random(),
      image: slide.image || "",
      mediaType: slide.mediaType || (isVideoUrl(slide.image) ? "video" : "image"),
      caption: slide.caption || "",
      subCaption: slide.subCaption || "",
    }));
    setStorySlides(slides);

    setShowStoryModal(true);
  };

  const handleDeleteStory = (index) => {
    setStoryToDelete({ story: storiesList[index], index });
  };

  const handleConfirmDeleteStory = async () => {
    if (!storyToDelete?.story) return;
    const { story } = storyToDelete;
    setStoryToDelete(null);

    const previous = storiesList;
    setStoriesList(storiesList.filter((item) => item.id !== story.id));
    try {
      await apiRequest(`/cms/stories/${story.id}`, {
        method: "DELETE",
        auth: true,
      });
      showToast("Story removed from the customer app.");
    } catch (err) {
      setStoriesList(previous);
      showToast(`Could not delete the story: ${err.message}`);
    }
  };

  const handleMoveStory = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= storiesList.length) return;
    const reordered = [...storiesList];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const updated = reordered.map((item, idx) => ({ ...item, sortOrder: idx }));
    const previous = storiesList;
    setStoriesList(updated);
    try {
      await Promise.all([
        apiRequest(`/cms/stories/${updated[index].id}`, {
          method: "PUT",
          auth: true,
          body: { sortOrder: index },
        }),
        apiRequest(`/cms/stories/${updated[targetIdx].id}`, {
          method: "PUT",
          auth: true,
          body: { sortOrder: targetIdx },
        }),
      ]);
      showToast("Story order updated.");
    } catch (err) {
      setStoriesList(previous);
      showToast(`Could not reorder stories: ${err.message}`);
    }
  };

  const handleSaveStory = async (e) => {
    e.preventDefault();
    if (!storyForm.title.trim()) return;

    if (storySlides.length === 0) {
      showToast("Add at least one slide before saving the story.");
      return;
    }
    if (!storyForm.image && !storySlides.some((slide) => slide.image)) {
      showToast("Upload a cover or slide image/video before saving the story.");
      return;
    }
    if (storyForm.startsAt && storyForm.endsAt && new Date(storyForm.endsAt) <= new Date(storyForm.startsAt)) {
      showToast("End date must be after the start date.");
      return;
    }

    const parsedSlides = storySlides.map((slide, idx) => {
      const url = slide.image || storyForm.image;
      const mediaType = slide.image
        ? slide.mediaType || (isVideoUrl(url) ? "video" : "image")
        : storyForm.mediaType || (isVideoUrl(url) ? "video" : "image");
      return {
        id: idx + 1,
        image: url,
        mediaType,
        caption: slide.caption || storyForm.title,
        subCaption: slide.subCaption || "",
      };
    });

    const coverUrl = storyForm.image || parsedSlides[0]?.image || "";
    const coverType = storyForm.image
      ? storyForm.mediaType || (isVideoUrl(coverUrl) ? "video" : "image")
      : parsedSlides[0]?.mediaType || (isVideoUrl(coverUrl) ? "video" : "image");

    const body = {
      title: storyForm.title,
      type: storyForm.type || "Customer Help Slider",
      mediaUrl: coverUrl,
      mediaType: coverType,
      // Optional "Book now" — a real catalogue service (Phase 22).
      target: groupIdToTarget(storyForm.groupId),
      status: storyForm.status || "Active",
      sortOrder: Number.isFinite(Number(storyForm.sortOrder)) ? Number(storyForm.sortOrder) : 0,
      startsAt: storyForm.startsAt ? new Date(storyForm.startsAt).toISOString() : null,
      endsAt: storyForm.endsAt ? new Date(storyForm.endsAt).toISOString() : null,
      slides: parsedSlides.map(({ image, mediaType, caption, subCaption }) => ({
        image,
        mediaType,
        caption,
        subCaption,
      })),
    };

    try {
      if (isEditingStory) {
        const existing = storiesList[editStoryIndex];
        const saved = await apiRequest(`/cms/stories/${existing.id}`, {
          method: "PUT",
          auth: true,
          body,
        });
        setStoriesList(
          storiesList.map((s2, i) =>
            i === editStoryIndex ? shapeStory(saved) : s2,
          ),
        );
      } else {
        const saved = await apiRequest("/cms/stories", {
          method: "POST",
          auth: true,
          body,
        });
        setStoriesList([...storiesList, shapeStory(saved)]);
      }
      setShowStoryModal(false);
      showToast(body.status === "Active" ? "Story published to the customer app." : "Story saved as a draft.");
    } catch (err) {
      showToast(`Could not save the story: ${err.message}`);
    }
  };

  const handleToggleStoryStatus = async (story) => {
    const nextStatus = story.status === "Active" ? "Scheduled" : "Active";
    if (nextStatus === "Active" && !story.image) {
      showToast("Add a cover or slide image before publishing this story.");
      return;
    }
    try {
      const saved = await apiRequest(`/cms/stories/${story.id}`, {
        method: "PUT",
        auth: true,
        body: { status: nextStatus },
      });
      setStoriesList((current) =>
        current.map((item) => item.id === story.id ? shapeStory(saved) : item),
      );
      showToast(nextStatus === "Active" ? "Story is now live in the customer app." : "Story removed from the customer app.");
    } catch (err) {
      showToast(`Could not update story status: ${err.message}`);
    }
  };

  const handleRefreshStories = async () => {
    try {
      const data = await apiRequest("/cms/stories/admin", { auth: true });
      setStoriesList((data || []).map(shapeStory));
      showToast("Stories refreshed from the server.");
    } catch (err) {
      showToast(`Could not refresh stories: ${err.message}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex relative">
      <Sidebar />

      <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar title="Customer App Customization" />

        <div className="p-6 space-y-6 flex-1">
          {successMessage && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl flex items-center gap-2 shadow-xs text-sm">
              <Sparkles size={16} />
              <span>{successMessage}</span>
            </div>
          )}

          {/* ---------------- SUBSECTION 1: CATEGORY CUSTOMIZATION ---------------- */}
          {activeSubSection === "categories" && (
            <div className="space-y-6 animate-in fade-in duration-300">
              {/* Categories Header Card */}
              <div className="flex flex-wrap justify-between items-center bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#0D47A1]">
                      <LayoutGrid size={18} />
                    </div>
                    <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
                      Dashboard Categories
                    </h2>
                    <span className="bg-blue-50 border border-blue-100 text-[#0D47A1] text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                      {categories.length} Categories
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium pl-10">
                    Configure the top category bar icons, booking services, and
                    target routes shown on the customer app home screen.
                  </p>
                </div>

                <div className="flex gap-2.5 items-center">
                  <button
                    onClick={handleResetCategories}
                    className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs">
                    <RotateCcw size={14} className="text-slate-500" /> Reset
                    Defaults
                  </button>
                  <button
                    onClick={handleOpenAddCategory}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-98">
                    <Plus size={15} /> Add Category
                  </button>
                </div>
              </div>

              {/* Categories Table Container */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-200/80">
                        <th className="px-6 py-3.5 w-16">#</th>
                        <th className="px-6 py-3.5">Category Name</th>
                        <th className="px-6 py-3.5">Icon Preview</th>
                        <th className="px-6 py-3.5">Target Route / Action</th>
                        <th className="px-6 py-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {categories.map((cat, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50/80 transition-colors group">
                          <td className="px-6 py-4 font-extrabold text-slate-400 font-mono text-xs">
                            {idx + 1}
                          </td>

                          <td className="px-6 py-4 font-bold text-slate-900 text-sm">
                            <span className="group-hover:text-[#0D47A1] transition-colors">
                              {cat.name}
                            </span>
                          </td>

                          <td className="px-6 py-4">
                            {isImageUrl(cat.icon) ? (
                              <img
                                src={cat.icon}
                                alt={cat.name}
                                className="w-9 h-9 object-contain border border-slate-200 rounded-xl p-1 bg-slate-50 shadow-2xs"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-2xl bg-blue-50/80 border border-blue-100/90 flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
                                <CategoryVectorIcon
                                  iconKey={
                                    cat.icon || detectIconFromName(cat.name)
                                  }
                                  className="w-5.5 h-5.5 text-[#0D47A1]"
                                />
                              </div>
                            )}
                          </td>

                          <td className="px-6 py-4">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200/60">
                              {cat.isForYou
                                ? "For You Feed"
                                : cat.isMore
                                  ? "More Category Page"
                                  : cat.isFridge
                                    ? "Refrigerator Booking"
                                    : cat.service
                                      ? `Service: ${cat.service}`
                                      : `Booking: /book/${cat.name}`}
                            </span>
                          </td>

                          <td className="px-6 py-4 text-right">
                            <div className="flex gap-2 justify-end items-center">
                              <button
                                onClick={() => handleOpenEditCategory(idx)}
                                className="p-2 text-slate-500 hover:text-[#0D47A1] hover:bg-blue-50 rounded-xl transition-all cursor-pointer"
                                title="Edit Category">
                                <Edit2 size={15} />
                              </button>
                              <button
                                onClick={() => handleDeleteCategory(idx)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                                title="Delete Category">
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Home layout: order, hide, rename and add the sections of the customer home screen */}
          {activeSubSection === "layout" && (
            <HomeLayoutEditor
              onToast={showToast}
              onOpenTab={(tab) => navigate(`/super-admin/customer-app-customization?tab=${tab}`)}
            />
          )}

          {/* Brands & Offers: its own editor, straight against /cms/home-tiles */}
          {activeSubSection === "brands" && <BrandCardsEditor onToast={showToast} />}

          {/* Most Booked / Appliance repair & service — tiles are real
              catalogue services (docs/master-catalogue Phase 22). */}
          {activeSubSection === "mostbooked" && (
            <ServiceTilesEditor placement="most-booked" onToast={showToast} />
          )}
          {activeSubSection === "applianceservices" && (
            <ServiceTilesEditor placement="appliance-service" onToast={showToast} />
          )}

          {/* ---------------- SUBSECTION 7: STORIES CUSTOMIZATION ---------------- */}
          {activeSubSection === "stories" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-xs">
                <div>
                  <h2 className="text-sm font-bold text-[#1E293B]">
                    Stories Customization
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Manage the Instagram-style story cards and sub-slides shown
                    on the user dashboard.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleRefreshStories}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors">
                    <RotateCcw size={14} /> Refresh
                  </button>
                  <button
                    onClick={handleOpenAddStory}
                    className="bg-[#0D47A1] hover:bg-blue-800 text-white px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs">
                    <Plus size={14} /> Add Story Card
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-[#64748B] font-semibold border-b border-[#E2E8F0]">
                      <th className="px-6 py-4">Position</th>
                      <th className="px-6 py-4">Story Cover Title</th>
                      <th className="px-6 py-4">Slides</th>
                      <th className="px-6 py-4">Preview</th>
                      <th className="px-6 py-4">Clicks</th>
                      <th className="px-6 py-4">Publication</th>
                      <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {storiesList.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-slate-400 font-semibold">
                          No stories yet. Click &quot;Add Story Card&quot; to publish your first image or video story.
                        </td>
                      </tr>
                    )}
                    {storiesList.map((story, idx) => (
                      <tr
                        key={story.id || idx}
                        className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-6 py-4 font-bold text-slate-500">
                          <div className="flex items-center gap-1.5">
                            <span className="w-5">{idx + 1}</span>
                            <div className="flex flex-col">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveStory(idx, -1)}
                                title="Move up"
                                className="text-slate-400 hover:text-[#0D47A1] disabled:opacity-30 cursor-pointer">
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === storiesList.length - 1}
                                onClick={() => handleMoveStory(idx, 1)}
                                title="Move down"
                                className="text-slate-400 hover:text-[#0D47A1] disabled:opacity-30 cursor-pointer">
                                <ArrowDown size={12} />
                              </button>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-bold text-[#1E293B]">
                          <div className="flex items-center gap-1.5">
                            <span>{story.title}</span>
                            {isVideoUrl(story.image, story.mediaType) && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-bold uppercase">
                                <Film size={10} /> Video
                              </span>
                            )}
                          </div>
                          {(story.startsAt || story.endsAt) && (
                            <p className="text-[10px] font-medium text-slate-400 mt-0.5">
                              {story.startsAt ? `From ${new Date(story.startsAt).toLocaleDateString()}` : "Now"}
                              {" → "}
                              {story.endsAt ? new Date(story.endsAt).toLocaleDateString() : "No end"}
                            </p>
                          )}
                        </td>
                        <td className="px-6 py-4 font-bold text-slate-600">
                          {story.slides?.length || 0} Slides
                        </td>
                        <td className="px-6 py-4">
                          {story.image && (isVideoUrl(story.image, story.mediaType) ? (
                            <video
                              src={story.image}
                              muted
                              playsInline
                              className="w-10 h-10 object-cover border border-slate-200 rounded-lg bg-slate-900"
                            />
                          ) : (
                            <img
                              src={story.image}
                              alt={story.title}
                              className="w-10 h-10 object-cover border border-slate-200 rounded-lg p-0.5 bg-slate-50"
                            />
                          ))}
                        </td>
                        <td className="px-6 py-4 font-bold text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <Eye size={12} className="text-slate-400" /> {story.clicks ?? 0}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() => handleToggleStoryStatus(story)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border transition-colors ${story.status === "Active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                            {story.status === "Active" ? "Live" : "Scheduled"}
                          </button>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex gap-2 justify-end">
                            <button
                              onClick={() => handleOpenEditStory(idx)}
                              title="Edit story"
                              className="p-1.5 text-slate-500 hover:text-[#0D47A1] hover:bg-slate-100 rounded-lg transition-colors">
                              <Edit2 size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteStory(idx)}
                              title="Delete story"
                              className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ---------------- SUBSECTION 2: BANNER CUSTOMIZATION ---------------- */}
          {activeSubSection === "banners" && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-xs">
                <h2 className="text-sm font-bold text-[#1E293B]">
                  Home page banners
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  The sliding banners on the customer home screen. Pick which
                  strip to edit. To add a banner strip of your own anywhere on
                  the home screen, use Home Layout → Add a section → Banner
                  carousel.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 bg-slate-100 p-1 rounded-xl self-start w-fit" role="tablist" aria-label="Banner strips">
                {BANNER_SETS.map((set) => (
                  <button
                    key={set.id}
                    type="button"
                    role="tab"
                    aria-selected={bannerSet === set.id}
                    onClick={() => setBannerSet(set.id)}
                    className={`px-4 py-1.5 text-[10.5px] font-bold rounded-lg transition-all cursor-pointer ${bannerSet === set.id ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-800"}`}>
                    {set.label}
                  </button>
                ))}
              </div>
              <BannerManager
                key={bannerSet}
                segment={bannerSet}
                heading={BANNER_SETS.find((set) => set.id === bannerSet)?.label}
                description={BANNER_SETS.find((set) => set.id === bannerSet)?.blurb}
                onToast={showToast}
              />
            </div>
          )}

        </div>
      </div>

      {/* Edit/Add Category Modal Overlay */}
      {showAddModal && (
        <div className="fixed inset-0 bg-[#052355]/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg p-6 shadow-2xl border border-slate-100 flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh]">
            <div className="flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {isEditing ? "Edit Category" : "Add New Category"}
                </h3>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  Configure category icon, brands, and appliance types.
                </p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 font-bold transition-colors">
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveCategory}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.target.tagName === "INPUT") {
                  e.preventDefault();
                }
              }}
              className="flex flex-col flex-1 min-h-0 gap-4">
              <div className="space-y-4 overflow-y-auto pr-1 flex-1 min-h-0 max-h-[75vh] no-scrollbar text-left">
                {/* 1. Basic Details */}
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                  <span className="text-[10px] font-black text-[#0D47A1] uppercase tracking-wider block">
                    1. Basic Details
                  </span>
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1 block">
                      Category Name *
                    </label>
                    <input
                      type="text"
                      value={categoryForm.name}
                      onChange={(e) => {
                        const newName = e.target.value;
                        const detected = detectIconFromName(newName);
                        setCategoryForm((prev) => ({
                          ...prev,
                          name: newName,
                          icon:
                            !isEditing && detected && iconMode === "preset"
                              ? detected
                              : prev.icon || "ac",
                        }));
                      }}
                      placeholder="e.g. Microwave, Chimney"
                      className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-[#0D47A1] transition-all"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                      Category Icon *
                    </label>
                    <div className="flex gap-4 mb-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name="iconSource"
                          checked={iconMode === "preset"}
                          onChange={() => {
                            setIconMode("preset");
                            setShowIconPicker(true);
                            if (
                              isImageUrl(categoryForm.icon)
                            ) {
                              setCategoryForm((prev) => ({
                                ...prev,
                                icon: "ac",
                              }));
                            }
                          }}
                        />
                        <span>Built-in Icon</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name="iconSource"
                          checked={iconMode === "upload"}
                          onChange={() => {
                            setIconMode("upload");
                          }}
                        />
                        <span>Upload Image</span>
                      </label>
                    </div>

                    {iconMode === "preset" ? (
                      !showIconPicker && categoryForm.icon ? (
                        <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl p-3 shadow-2xs">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center">
                              <CategoryVectorIcon
                                iconKey={categoryForm.icon}
                                className="w-6 h-6 text-[#0D47A1]"
                              />
                            </div>
                            <div>
                              <span className="text-xs font-bold text-slate-800 block">
                                {AVAILABLE_ICONS.find(
                                  (i) => i.id === categoryForm.icon,
                                )?.label || categoryForm.icon}
                              </span>
                              <span className="text-[10px] text-slate-400 font-medium block">
                                Selected Built-in Icon
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowIconPicker(true)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer">
                            Change Icon
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex justify-between items-center px-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              Choose Icon
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowIconPicker(false)}
                              className="text-xs text-[#0D47A1] font-bold hover:underline cursor-pointer">
                              Close Grid ✕
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2.5 pt-1 bg-white p-3 border border-slate-200 rounded-2xl">
                            {AVAILABLE_ICONS.map((ico) => {
                              const isSelected = categoryForm.icon === ico.id;
                              return (
                                <button
                                  key={ico.id}
                                  type="button"
                                  onClick={() => {
                                    setCategoryForm({
                                      ...categoryForm,
                                      icon: ico.id,
                                    });
                                    setShowIconPicker(false);
                                  }}
                                  className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all cursor-pointer ${
                                    isSelected
                                      ? "bg-blue-50 border-2 border-[#0D47A1] shadow-xs scale-105"
                                      : "bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300"
                                  }`}
                                  title={ico.label}>
                                  <CategoryVectorIcon
                                    iconKey={ico.id}
                                    className={`w-6 h-6 ${isSelected ? "text-[#0D47A1]" : "text-slate-500"}`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="flex items-center gap-3 bg-white border border-dashed border-slate-200 rounded-xl p-3">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleCategoryFileChange}
                          className="w-full text-xs text-slate-500 file:mr-3 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[10px] file:font-semibold file:bg-blue-50 file:text-[#0D47A1] hover:file:bg-blue-100 cursor-pointer"
                          required={
                            !isImageUrl(categoryForm.icon)
                          }
                        />
                        {isImageUrl(categoryForm.icon) && (
                            <img
                              src={categoryForm.icon}
                              alt="Preview"
                              className="w-9 h-9 object-contain border border-slate-200 rounded-xl p-0.5 bg-white shrink-0 shadow-2xs"
                            />
                          )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100/80 space-y-3">
                  {/* Advanced Mode Section - Open automatically */}
                  <details open className="mt-2 text-xs">
                    <summary className="cursor-pointer text-[10px] font-extrabold text-[#0D47A1] hover:underline">
                      Advanced Options & Technical Flags
                    </summary>
                    <div className="mt-3 space-y-3 p-3 bg-white rounded-xl border border-slate-200">
                      <div className="flex flex-wrap gap-4 pt-1">
                        <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={categoryForm.isForYou}
                            onChange={(e) =>
                              setCategoryForm({
                                ...categoryForm,
                                isForYou: e.target.checked,
                              })
                            }
                          />
                          <span>"For You" Feed</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={categoryForm.isMore}
                            onChange={(e) =>
                              setCategoryForm({
                                ...categoryForm,
                                isMore: e.target.checked,
                              })
                            }
                          />
                          <span>"More" Link</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={categoryForm.isFridge}
                            onChange={(e) =>
                              setCategoryForm({
                                ...categoryForm,
                                isFridge: e.target.checked,
                              })
                            }
                          />
                          <span>Refrigerator Specific</span>
                        </label>
                      </div>
                    </div>
                  </details>
                </div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-[#0D47A1] hover:bg-blue-800 text-white font-bold py-2.5 rounded-xl text-xs transition-all shadow-sm cursor-pointer">
                  Save Category & Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit/Add Brand Offer Modal Overlay */}
      {/* Edit/Add Story Modal Overlay */}
      {showStoryModal && (
        <div className="fixed inset-0 bg-[#052355]/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl border border-slate-100 flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh]">
            <div className="flex justify-between items-center shrink-0">
              <h3 className="text-base font-bold text-[#1E293B]">
                {isEditingStory ? "Edit Story Card" : "Add Story Card"}
              </h3>
              <button
                onClick={() => setShowStoryModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold">
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveStory}
              className="flex flex-col flex-1 min-h-0 gap-4">
              <div className="space-y-4 overflow-y-auto pr-1 flex-1 min-h-0 max-h-[75vh] no-scrollbar">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-150 space-y-3">
                  <span className="text-[10px] font-bold text-[#0D47A1] uppercase tracking-wider block font-sans">
                    1. Story Cover Customization
                  </span>

                  <div>
                    <label className="text-xs font-semibold text-[#64748B] mb-1 block">
                      Story Title *
                    </label>
                    <input
                      type="text"
                      value={storyForm.title}
                      onChange={(e) =>
                        setStoryForm({ ...storyForm, title: e.target.value })
                      }
                      placeholder="e.g. Cold showers in winter? Hard pass"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1] transition-all"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-[#64748B] mb-1 block">Story Type</label>
                      <select
                        value={storyForm.type || "Customer Help Slider"}
                        onChange={(e) => setStoryForm({ ...storyForm, type: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1]">
                        <option>Customer Help Slider</option>
                        <option>Promo Banner</option>
                        <option>Informational</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#64748B] mb-1 block">Publication</label>
                      <select
                        value={storyForm.status || "Active"}
                        onChange={(e) => setStoryForm({ ...storyForm, status: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1]">
                        <option value="Active">Live now</option>
                        <option value="Scheduled">Draft / scheduled</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-[#64748B] mb-1 block">Start date (optional)</label>
                      <input
                        type="datetime-local"
                        value={storyForm.startsAt || ""}
                        onChange={(e) => setStoryForm({ ...storyForm, startsAt: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1]"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[#64748B] mb-1 block">End date (optional)</label>
                      <input
                        type="datetime-local"
                        value={storyForm.endsAt || ""}
                        onChange={(e) => setStoryForm({ ...storyForm, endsAt: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="story-book-service" className="text-xs font-semibold text-[#64748B] mb-1 block">
                      &quot;Book now&quot; service
                    </label>
                    <ServiceGroupSelect
                      id="story-book-service"
                      value={storyForm.groupId}
                      onChange={(groupId) => setStoryForm({ ...storyForm, groupId })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-[#0D47A1] transition-all"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Adds a button in the story that opens this service&apos;s booking. It hides itself while the service isn&apos;t bookable.</p>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#64748B] mb-1 block">
                      Upload Cover Image or Video *
                    </label>
                    <div className="flex items-center gap-3 bg-white border border-dashed border-slate-200 rounded-lg p-1.5">
                      <input
                        type="file"
                        accept="image/*,video/mp4,video/webm,video/quicktime"
                        onChange={handleStoryFileChange}
                        className="w-full text-xs text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-[9.5px] file:font-semibold file:bg-blue-50 file:text-[#0D47A1] hover:file:bg-blue-100 cursor-pointer"
                      />
                      {storyForm.image && (isVideoUrl(storyForm.image, storyForm.mediaType) ? (
                        <video
                          src={storyForm.image}
                          muted
                          playsInline
                          className="w-10 h-8 object-cover border border-slate-200 rounded-md bg-slate-900 shrink-0"
                        />
                      ) : (
                        <img
                          src={storyForm.image}
                          alt="Preview"
                          className="w-10 h-8 object-contain border border-slate-200 rounded-md bg-white shrink-0"
                        />
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">Images up to 10 MB, videos (MP4, WebM, MOV) up to 50 MB.</p>
                  </div>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-150 space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-bold text-[#0D47A1] uppercase tracking-wider">
                      2. Slides / Frames List *
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setStorySlides([
                          ...storySlides,
                          {
                            id: Date.now(),
                            image: "",
                            caption: "",
                            subCaption: "",
                          },
                        ])
                      }
                      className="bg-white hover:bg-slate-50 text-[#0D47A1] border border-slate-200 px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all">
                      + Add Slide
                    </button>
                  </div>

                  {storySlides.length > 0 ? (
                    <div className="space-y-4 max-h-[35vh] overflow-y-auto pr-1">
                      {storySlides.map((slide, sIdx) => (
                        <div
                          key={slide.id}
                          className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 relative shadow-2xs">
                          <div className="flex justify-between items-center border-b border-slate-100 pb-1.5">
                            <span className="text-[10px] font-bold text-slate-500">
                              Slide #{sIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setStorySlides(
                                  storySlides.filter((s) => s.id !== slide.id),
                                )
                              }
                              className="p-1 text-slate-400 hover:text-red-600 rounded-lg transition-colors">
                              <Trash2 size={13} />
                            </button>
                          </div>

                          <div>
                            <label className="text-[9px] font-bold text-slate-400 block mb-0.5">
                              Upload Slide Image or Video *
                            </label>
                            <div className="flex items-center gap-2 bg-slate-50 border border-dashed border-slate-200 rounded-md p-1">
                              <input
                                type="file"
                                accept="image/*,video/mp4,video/webm,video/quicktime"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    setStoryUploading(true);
                                    uploadMedia(file)
                                      .then(({ url, mediaType }) => {
                                        setStorySlides((prev) =>
                                          prev.map((s) =>
                                            s.id === slide.id
                                              ? { ...s, image: url, mediaType }
                                              : s,
                                          ),
                                        );
                                      })
                                      .catch((err) => showToast(err.message || "Media upload failed."))
                                      .finally(() => setStoryUploading(false));
                                  }
                                }}
                                className="w-full text-[10px] text-slate-500 file:mr-2 file:py-0.5 file:px-1.5 file:rounded file:border-0 file:text-[9px] file:font-semibold file:bg-blue-50 file:text-[#0D47A1] hover:file:bg-blue-100 cursor-pointer"
                              />
                              {slide.image && (isVideoUrl(slide.image, slide.mediaType) ? (
                                <video
                                  src={slide.image}
                                  muted
                                  playsInline
                                  className="w-10 h-8 object-cover border border-slate-200 rounded bg-slate-900 shrink-0"
                                />
                              ) : (
                                <img
                                  src={slide.image}
                                  alt=""
                                  className="w-10 h-8 object-contain border border-slate-200 rounded bg-white shrink-0"
                                />
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 block mb-0.5">
                                Slide Caption *
                              </label>
                              <input
                                type="text"
                                value={slide.caption}
                                onChange={(e) =>
                                  setStorySlides(
                                    storySlides.map((s) =>
                                      s.id === slide.id
                                        ? { ...s, caption: e.target.value }
                                        : s,
                                    ),
                                  )
                                }
                                placeholder="e.g. Cold showers in winter?"
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs outline-none focus:border-[#0D47A1] transition-all"
                                required
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 block mb-0.5">
                                Slide Sub-caption
                              </label>
                              <input
                                type="text"
                                value={slide.subCaption}
                                onChange={(e) =>
                                  setStorySlides(
                                    storySlides.map((s) =>
                                      s.id === slide.id
                                        ? { ...s, subCaption: e.target.value }
                                        : s,
                                    ),
                                  )
                                }
                                placeholder="e.g. Your geyser deserves a check-up."
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs outline-none focus:border-[#0D47A1] transition-all"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[10px] text-red-500 italic bg-red-50 border border-red-100 rounded-lg p-3 text-center font-semibold">
                      Please add at least one story slide.
                    </div>
                  )}
                </div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowStoryModal(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 rounded-lg text-xs transition-all">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={storySlides.length === 0 || storyUploading}
                  className="flex-1 bg-[#0D47A1] hover:bg-blue-800 text-white font-semibold py-2.5 rounded-lg text-xs transition-all shadow-sm disabled:opacity-50">
                  {storyUploading ? "Uploading media..." : "Save Story Card"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-app Delete Story Confirmation Modal */}
      {storyToDelete && (
        <div className="fixed inset-0 bg-[#052355]/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl border border-slate-100 space-y-4">
            <h3 className="text-base font-bold text-[#1E293B]">Delete story?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Remove <span className="font-bold text-slate-800">&quot;{storyToDelete.story.title}&quot;</span> from the customer app? This action cannot be undone.
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStoryToDelete(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2 rounded-lg text-xs transition-all">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteStory}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-semibold py-2 rounded-lg text-xs transition-all">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerAppCustomization;
