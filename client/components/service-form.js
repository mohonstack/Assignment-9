"use client"

import * as React from "react"

import { authedApi } from "@/lib/api"
import {
  CATEGORIES,
  EMPTY_SERVICE,
  SERVICE_MODES,
  serviceToForm,
  validateService,
} from "@/lib/service-validation"
import { useToast } from "@/components/toast"

/* ------------------------------------------------------------------ *
 * Add / edit service modal (technician dashboard).
 *
 * - client validation mirrors the server Zod schema (UX only — the API
 *   re-validates every field)
 * - the image file is read as a base64 data URL and uploaded through the
 *   JWT-protected server proxy POST /api/upload/imgbb (ImgBB); the returned
 *   https URL is what gets stored on the listing. A URL field stays visible
 *   as a fallback for already-hosted images.
 * - the API decides the moderation state: create → pending, edit → pending
 * ------------------------------------------------------------------ */

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif|avif)$/i

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error("Could not read that file."))
    reader.readAsDataURL(file)
  })
}

export function ServiceFormModal({ service = null, onClose, onSaved }) {
  const toast = useToast()
  const isEdit = Boolean(service?._id)

  const [values, setValues] = React.useState(() => serviceToForm(service || EMPTY_SERVICE))
  const [errors, setErrors] = React.useState({})
  const [pending, setPending] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)

  // Close on Escape + lock background scroll while the dialog is open.
  React.useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape" && !pending && !uploading) onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose, pending, uploading])

  function setField(field) {
    return (event) => {
      const value = event.target.value
      setValues((v) => ({ ...v, [field]: value }))
      setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
    }
  }

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = "" // allow picking the same file again after a failure
    if (!file) return

    if (!IMAGE_TYPES.test(file.type)) {
      toast.error("Choose a PNG, JPG, WEBP, GIF or AVIF image.")
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Image must be 8 MB or smaller.")
      return
    }

    setUploading(true)
    try {
      const dataUrl = await readAsDataUrl(file)
      const res = await authedApi("/api/upload/imgbb", {
        method: "POST",
        body: { image: dataUrl, name: file.name },
      })
      setValues((v) => ({ ...v, image: res.url }))
      setErrors((e) => ({ ...e, image: undefined }))
      toast.success("Image uploaded to ImgBB.")
    } catch (err) {
      toast.error(err.message || "Image upload failed. Please try again.")
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()

    // Client-side validation (the server repeats it — never trust the client).
    const check = validateService(values)
    if (!check.ok) {
      setErrors(check.fields)
      toast.error(check.message)
      return
    }
    setErrors({})
    setPending(true)
    try {
      const res = await authedApi(isEdit ? `/api/services/${service._id}` : "/api/services", {
        method: isEdit ? "PATCH" : "POST",
        body: check.data,
      })
      onSaved(res.service, isEdit)
    } catch (err) {
      toast.error(err.message || "Could not save the service. Please try again.")
    } finally {
      setPending(false)
    }
  }

  const busy = pending || uploading

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="service-form-title">
        <div className="modal-head">
          <div>
            <h2 id="service-form-title">{isEdit ? "Edit service" : "Add a new service"}</h2>
            <p className="meta">
              {isEdit
                ? "Saving sends this listing back to pending admin approval."
                : "New listings are reviewed by an admin before they appear in the catalog."}
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close dialog"
            onClick={onClose}
            disabled={pending}
          >
            ×
          </button>
        </div>

        <form className="modal-body service-form" onSubmit={handleSubmit} noValidate>
          <div className="modal-scroll">
          <label className="field" htmlFor="svc-title">
            <span>Title</span>
            <input
              id="svc-title"
              className={`input${errors.title ? " input-invalid" : ""}`}
              type="text"
              name="title"
              placeholder="e.g. iPhone screen replacement"
              value={values.title}
              onChange={setField("title")}
              aria-invalid={errors.title ? true : undefined}
            />
            {errors.title && (
              <span className="field-error" role="alert">
                {errors.title}
              </span>
            )}
          </label>

          <div className="form-row">
            <label className="field" htmlFor="svc-category">
              <span>Category</span>
              <select
                id="svc-category"
                className={`input${errors.category ? " input-invalid" : ""}`}
                name="category"
                value={values.category}
                onChange={setField("category")}
                aria-invalid={errors.category ? true : undefined}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {errors.category && (
                <span className="field-error" role="alert">
                  {errors.category}
                </span>
              )}
            </label>

            <label className="field" htmlFor="svc-mode">
              <span>Service mode</span>
              <select
                id="svc-mode"
                className={`input${errors.serviceMode ? " input-invalid" : ""}`}
                name="serviceMode"
                value={values.serviceMode}
                onChange={setField("serviceMode")}
                aria-invalid={errors.serviceMode ? true : undefined}
              >
                {SERVICE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {errors.serviceMode && (
                <span className="field-error" role="alert">
                  {errors.serviceMode}
                </span>
              )}
            </label>
          </div>

          <label className="field" htmlFor="svc-description">
            <span>Description</span>
            <textarea
              id="svc-description"
              className={`input textarea${errors.description ? " input-invalid" : ""}`}
              name="description"
              rows={4}
              placeholder="What is included, what the customer should expect…"
              value={values.description}
              onChange={setField("description")}
              aria-invalid={errors.description ? true : undefined}
            />
            {errors.description && (
              <span className="field-error" role="alert">
                {errors.description}
              </span>
            )}
          </label>

          <div className="field">
            <span>Service image</span>
            <div className="upload-box">
              {/^https?:\/\//.test(values.image) && (
                <div className="upload-preview">
                  <img src={values.image} alt="Service preview" />
                </div>
              )}
              <div className="upload-actions">
                <label
                  className={`btn-ghost btn-sm upload-label${uploading ? " is-disabled" : ""}`}
                  htmlFor="svc-image-file"
                >
                  {uploading ? "Uploading…" : values.image ? "Replace image" : "Upload image"}
                </label>
                <input
                  id="svc-image-file"
                  className="sr-only"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  onChange={handleFile}
                  disabled={busy}
                />
                <span className="meta">
                  {uploading ? "Sending to ImgBB…" : "PNG, JPG, WEBP, GIF or AVIF · max 8 MB"}
                </span>
              </div>
              <input
                className={`input${errors.image ? " input-invalid" : ""}`}
                type="url"
                name="image"
                aria-label="Image URL"
                placeholder="https://i.ibb.co/… (upload above or paste an image URL)"
                value={values.image}
                onChange={setField("image")}
                aria-invalid={errors.image ? true : undefined}
              />
            </div>
            {errors.image && (
              <span className="field-error" role="alert">
                {errors.image}
              </span>
            )}
          </div>

          <div className="form-row">
            <label className="field" htmlFor="svc-price">
              <span>Base price (USD)</span>
              <input
                id="svc-price"
                className={`input${errors.basePrice ? " input-invalid" : ""}`}
                type="number"
                name="basePrice"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="45"
                value={values.basePrice}
                onChange={setField("basePrice")}
                aria-invalid={errors.basePrice ? true : undefined}
              />
              {errors.basePrice && (
                <span className="field-error" role="alert">
                  {errors.basePrice}
                </span>
              )}
            </label>

            <label className="field" htmlFor="svc-duration">
              <span>Estimated duration</span>
              <input
                id="svc-duration"
                className={`input${errors.estimatedDuration ? " input-invalid" : ""}`}
                type="text"
                name="estimatedDuration"
                placeholder="e.g. 1.5–2 hours"
                value={values.estimatedDuration}
                onChange={setField("estimatedDuration")}
                aria-invalid={errors.estimatedDuration ? true : undefined}
              />
              {errors.estimatedDuration && (
                <span className="field-error" role="alert">
                  {errors.estimatedDuration}
                </span>
              )}
            </label>
          </div>

          <label className="field" htmlFor="svc-area">
            <span>Service area</span>
            <input
              id="svc-area"
              className={`input${errors.serviceArea ? " input-invalid" : ""}`}
              type="text"
              name="serviceArea"
              placeholder="e.g. Mirpur, Dhanmondi & Uttara, Dhaka"
              value={values.serviceArea}
              onChange={setField("serviceArea")}
              aria-invalid={errors.serviceArea ? true : undefined}
            />
            {errors.serviceArea && (
              <span className="field-error" role="alert">
                {errors.serviceArea}
              </span>
            )}
          </label>
          </div>

          <div className="modal-foot">
            <button type="button" className="btn-ghost" onClick={onClose} disabled={pending}>
              Cancel
            </button>
            <button className="btn-primary" type="submit" disabled={busy}>
              {pending
                ? "Saving…"
                : isEdit
                  ? "Save changes"
                  : "Submit for approval"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
