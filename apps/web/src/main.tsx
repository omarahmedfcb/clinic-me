import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "./design-system/Toast.tsx";
import { LocaleProvider } from "./i18n/locale-context.tsx";
import { LoginPage } from "./features/auth/LoginPage.tsx";
import { GalleryPage } from "./features/gallery/GalleryPage.tsx";
import "./index.css";

const container = document.getElementById("root");
if (container === null) throw new Error("#root is missing from index.html.");

/**
 * Which screen to render, chosen from the path.
 *
 * Deliberately not a router. There are two screens, and react-router would be a dependency added
 * to choose between them -- the authenticated shell is the thing that will actually need routing,
 * and it should be the change that introduces it, with its own review. `/gallery` keeps the
 * component gallery reachable for review; everything else is the login screen.
 */
const screen = window.location.pathname.startsWith("/gallery") ? <GalleryPage /> : <LoginPage />;

createRoot(container).render(
  <StrictMode>
    <LocaleProvider>
      <ToastProvider>{screen}</ToastProvider>
    </LocaleProvider>
  </StrictMode>,
);
