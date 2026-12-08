import { Route, Routes } from "react-router";
import { AppStateProvider } from "./appState.tsx";
import { AuthGate } from "./auth.tsx";
import { Layout } from "./components/Layout.tsx";
import { FlashProvider } from "./flash.tsx";
import Dashboard from "./pages/Dashboard.tsx";
import InsightsPage from "./pages/InsightsPage.tsx";
import NotFound from "./pages/NotFound.tsx";
import NewReceiptPage from "./pages/NewReceiptPage.tsx";
import ReceiptPage from "./pages/ReceiptPage.tsx";
import ReceiptsPage from "./pages/ReceiptsPage.tsx";
import SettingsPage from "./pages/SettingsPage.tsx";

export default function App() {
  return (
    <FlashProvider>
      <AuthGate>
      <AppStateProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/receipts" element={<ReceiptsPage />} />
            <Route path="/receipts/new" element={<NewReceiptPage />} />
            <Route path="/receipts/:id" element={<ReceiptPage />} />
            <Route path="/insights" element={<InsightsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Layout>
      </AppStateProvider>
      </AuthGate>
    </FlashProvider>
  );
}
