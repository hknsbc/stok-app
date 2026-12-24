"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

// Kök layout dahil her şey çöktüğünde gösterilir; hatayı Sentry'ye iletir.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="tr">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", margin: 0, background: "#f8fafc" }}>
        <div style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <h1 style={{ fontSize: 22, color: "#0f172a", marginBottom: 8 }}>Bir şeyler ters gitti</h1>
          <p style={{ color: "#475569", fontSize: 14, lineHeight: 1.6, marginBottom: 20 }}>
            Beklenmeyen bir hata oluştu. Sorun bize iletildi. Lütfen tekrar deneyin.
          </p>
          <button onClick={reset} style={{ background: "#4f46e5", color: "white", border: 0, borderRadius: 8, padding: "10px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            Tekrar dene
          </button>
        </div>
      </body>
    </html>
  );
}
