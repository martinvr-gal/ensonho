import type { Metadata } from "next";
import "./globals.css";
import { SessionProvider } from "./session";
import { LoadingOverlay } from "./loading-overlay";

export const metadata: Metadata = {
  title: "Ensoño Xapón | 夢の家",
  description: "Vivendas xaponesas para comprar ou alugar.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="gl">
      <body><SessionProvider>{children}<LoadingOverlay /></SessionProvider></body>
    </html>
  );
}
