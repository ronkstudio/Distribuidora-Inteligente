"use client";

import { ConfirmProvider } from "@/components/ui/Modal";
import { ToastProvider } from "@/components/ui/Toast";
import { StoreProvider } from "@/lib/store/StoreProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <StoreProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </StoreProvider>
    </ToastProvider>
  );
}
