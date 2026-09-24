import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Axiom Prep API",
  description: "Axiom Prep API",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
