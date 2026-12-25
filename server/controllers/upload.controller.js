/**
 * Upload controller — ImgBB image hosting for service pictures.
 *
 * Why a server proxy instead of calling ImgBB from the browser?
 *   - IMG_BB_API_KEY stays on the server (never in a NEXT_PUBLIC_ bundle)
 *   - the upload is behind JWT + role middleware, so anonymous visitors
 *     cannot burn the API quota
 *   - the response is normalised to a plain https URL that the services
 *     schema accepts (the listing stores that URL, never the raw file)
 *
 * Input is a base64 `data:` URL produced by FileReader in the browser
 * (express.json already caps the body at 10 MB), or an existing https image
 * URL which ImgBB mirrors for us.
 */
import { ApiError } from "../middleware/error.js";

/** Image types ImgBB accepts from this client. */
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/** Upper bound on the base64 payload we forward (~9.5 MB of file). */
const MAX_BASE64_CHARS = 13000000;

/**
 * ImgBB endpoint. `IMG_BB_API_URL` is an optional override used by the test
 * suite (a local mock) or a staging proxy; production keeps the real host.
 */
function imgbbEndpoint(key) {
  const base = (process.env.IMG_BB_API_URL || "https://api.imgbb.com").replace(/\/+$/, "");
  return `${base}/1/upload?key=${encodeURIComponent(key)}`;
}

/** How long we wait for ImgBB before giving the user a retryable error. */
const UPLOAD_TIMEOUT_MS = 30000;

const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i;
const HTTP_URL_RE = /^https?:\/\/\S+$/i;

/**
 * POST /api/upload/imgbb  (technician | admin)
 * body: { image: "<data URL | https URL>", name?: "service-photo" }
 * 201:  { success, url, thumb, deleteUrl, width, height }
 */
export async function uploadImage(req, res) {
  const { image, name } = req.body;
  if (typeof image !== "string" || !image.trim())
    throw new ApiError(400, "image: an image is required.");

  const form = new FormData();
  const key = process.env.IMG_BB_API_KEY;

  if (HTTP_URL_RE.test(image)) {
    // Already-hosted image: hand ImgBB the URL and let it mirror the file.
    form.append("url", image.trim());
  } else {
    const match = DATA_URL_RE.exec(image);
    if (!match) {
      throw new ApiError(
        400,
        "image: expected an image data URL (data:image/…;base64,…) or an https URL.",
      );
    }
    const mime = match[1].toLowerCase();
    const base64 = match[2].replace(/\s+/g, "");
    if (!ALLOWED_MIME.has(mime))
      throw new ApiError(400, `Unsupported image type: ${mime}.`);
    if (base64.length > MAX_BASE64_CHARS)
      throw new ApiError(400, "That file is too large (max ~9 MB).");

    form.append("image", base64);
    if (name) form.append("name", String(name).slice(0, 100));
  }

  if (!key) {
    // Optional integration: fail with an actionable message instead of a
    // cryptic upstream 401 (see middleware/validate.js assertEnv notes).
    throw new ApiError(
      503,
      "Image upload is not configured (IMG_BB_API_KEY is missing on the server).",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

  let upstream;
  try {
    upstream = await fetch(imgbbEndpoint(key), {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(502, "Image host is unreachable. Please try again.");
  } finally {
    clearTimeout(timer);
  }

  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok || !payload?.data?.url) {
    throw new ApiError(
      502,
      payload?.error?.message || "ImgBB rejected that image. Try another file.",
    );
  }

  res.status(201).json({
    success: true,
    // display_url is the stable public link stored on the service listing.
    url: payload.data.display_url || payload.data.url,
    thumb: payload.data.thumb?.url || payload.data.thumb?.url || "",
    deleteUrl: payload.data.delete_url || "",
    width: payload.data.width || null,
    height: payload.data.height || null,
    size: payload.data.size || null,
  });
}
