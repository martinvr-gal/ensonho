import type { Metadata } from "next";
import "./globals.css";
import { SessionProvider } from "./session";

export const metadata: Metadata = {
  title: "Ensoño Xapón | 夢の家",
  description: "Vivendas xaponesas para comprar ou alugar.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="gl">
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
