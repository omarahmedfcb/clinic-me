import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { ToastProvider } from "./design-system/Toast.tsx";
import { LocaleProvider } from "./i18n/locale-context.tsx";
import "./index.css";

const container = document.getElementById("root");
if (container === null) throw new Error("#root is missing from index.html.");

createRoot(container).render(
  <StrictMode>
    <LocaleProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </LocaleProvider>
  </StrictMode>,
);
