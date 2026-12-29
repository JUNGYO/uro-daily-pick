import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// An open tab may still reference a previous Pages build after a deploy.
// Only recover the read-only Insights route, at most once per minute per tab.
if (import.meta.env.PROD) {
  window.addEventListener("vite:preloadError", (event) => {
    if (!navigator.onLine || !location.pathname.endsWith("/insights")) return;
    if (!/Insights-[\w-]+\.(?:css|js)\b/i.test(event.payload?.message || "")) return;
    const key = "insights-asset-retry";
    try {
      if (Date.now() - Number(sessionStorage.getItem(key)) < 60000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    event.preventDefault();
    location.reload();
  });
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => {}),
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
