import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "./design-system/Toast.tsx";
import { GalleryPage } from "./features/gallery/GalleryPage.tsx";
import "./index.css";

const container = document.getElementById("root");
if (container === null) throw new Error("#root is missing from index.html.");

createRoot(container).render(
  <StrictMode>
    <ToastProvider>
      <GalleryPage />
    </ToastProvider>
  </StrictMode>,
);
