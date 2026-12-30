import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createControlApi } from "./api/control-api";
import { openSession } from "./api/open-session";
import { readShownWarning } from "./api/shown-warning";
import { App } from "./app";
import "./style.css";

const root = document.querySelector("#root");
if (!root) {
  throw new Error("index.html has no #root element");
}

const start = async (): Promise<void> => {
  const shownWarning = readShownWarning(window.location.hash);
  const token = await openSession(window);
  createRoot(root).render(
    <StrictMode>
      <App api={token ? createControlApi(token) : undefined} shownWarning={shownWarning} />
    </StrictMode>,
  );
};

void start();
