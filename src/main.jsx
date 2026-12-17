import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import { ThemeProvider } from "./theme.jsx";
import { ToastProvider, ConfirmProvider } from "./components/ui.jsx";
import "./index.css";
// error-hub-integration@1.1.0 — browser errors → POST /api/error-hub/client-errors
import { installErrorHubCapture, ErrorHubBoundary } from "./utils/errorHubClient.jsx";

installErrorHubCapture();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <BrowserRouter>
            <AuthProvider>
              <ErrorHubBoundary>
                <App />
              </ErrorHubBoundary>
            </AuthProvider>
          </BrowserRouter>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  </React.StrictMode>
);
