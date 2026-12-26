import type { Metadata } from "next";
import "@fontsource-variable/inter";
import { SiteHeader } from "@/components/SiteHeader";
import { themeScript } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "CiteVault",
  description: "Ask questions about your documents and get cited answers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script can add a class to <html> before React loads, which React would otherwise warn about.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen antialiased">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
