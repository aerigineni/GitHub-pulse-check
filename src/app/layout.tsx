import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pulse Check — GitHub Analytics Agent",
  description:
    "Ask a question about any public GitHub repo and get an interactive dashboard back. Powered by Next.js, Trigger.dev, and ClickHouse.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
