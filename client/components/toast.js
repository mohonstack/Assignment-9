"use client"

import * as React from "react"

/**
 * Minimal toast notifications (no extra dependency — plain CSS in
 * globals.css). Mounted once in the root layout; use anywhere via
 * `const toast = useToast()`:
 *
 *   toast.success("Account created!")
 *   toast.error("Invalid email or password.")
 *
 * Success/error toasts auto-dismiss; screen readers announce them through
 * the aria-live region.
 */
const ToastContext = React.createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = React.useState([])
  const nextId = React.useRef(0)

  const dismiss = React.useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id))
  }, [])

  const push = React.useCallback(
    (type, message) => {
      const id = ++nextId.current
      setToasts((list) => [...list, { id, type, message }])
      setTimeout(() => dismiss(id), 4500)
    },
    [dismiss],
  )

  const api = React.useMemo(
    () => ({
      success: (message) => push("success", message),
      error: (message) => push("error", message),
      dismiss,
    }),
    [push, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`}>
            <span className="toast-badge" aria-hidden="true">
              {t.type === "success" ? "✓" : "!"}
            </span>
            <span className="toast-message">{t.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = React.useContext(ToastContext)
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>")
  return ctx
}
