import type { Metadata } from "next";
import { bigShoulders, geistMono, geistSans } from "../_fonts";
import "../globals.css";

export const metadata: Metadata = {
  title: "Zemmer",
  description: "Gym management by Zemmer",
  // Absolute URLs for the Open Graph image (app/opengraph-image.png) in shared links.
  metadataBase: process.env.APP_URL ? new URL(process.env.APP_URL) : undefined,
};

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${bigShoulders.variable} font-sans antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
