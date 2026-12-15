import type { Metadata, Viewport } from "next";
import { geistMono, geistSans } from "../_fonts";
import { RegisterServiceWorker } from "./register-sw";
import "../globals.css";

export const metadata: Metadata = {
  title: "Zemmer",
  description: "Your gym membership, classes and check-in",
  manifest: "/m/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Zemmer",
    statusBarStyle: "default",
  },
  // Zemmer logo kit icons (the favicon and icon.svg come from app/).
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/m/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/m/apple-touch-icon.png",
  },
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
};

export const viewport: Viewport = {
  themeColor: "#204289",
  width: "device-width",
  initialScale: 1,
};

export default function MemberLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}
      >
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
