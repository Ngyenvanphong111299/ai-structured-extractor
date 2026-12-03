import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Structured Extractor — Phong Nguyen",
  description:
    "Turn messy order emails, invoices, and product CSVs into validated JSON for e-commerce back-office workflows.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
