import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@speckit-studio/agent-chat-ui/styles.css";
import "./styles.css";
import { App } from "./app";
import { AppErrorBoundary } from "./components/shell/app-error-boundary";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
