import "./zod-config.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme.css";
import "./design.css";
import { ApiContext } from "./api/context.ts";
import { connect } from "./api/create-api.ts";
import { App } from "./app.tsx";
import { ToastProvider } from "./components/toast.tsx";

const { api, demo } = await connect(location.search);
const queries = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always", refetchOnWindowFocus: false }, mutations: { networkMode: "always" } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <ApiContext value={api}>
        <ToastProvider><App demo={demo} /></ToastProvider>
      </ApiContext>
    </QueryClientProvider>
  </StrictMode>,
);
