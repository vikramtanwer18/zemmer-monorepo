import localFont from "next/font/local";

export const geistSans = localFont({
  src: "./GeistVF.woff",
  variable: "--font-geist-sans",
});

export const geistMono = localFont({
  src: "./GeistMonoVF.woff",
  variable: "--font-geist-mono",
});

/**
 * The Zemmer display face (headlines on the sign-in, sign-up and onboarding pages, as on the
 * website). Big Shoulders, SIL Open Font License; never below 24 px.
 */
export const bigShoulders = localFont({
  src: "./BigShoulders-ExtraBold.ttf",
  weight: "800",
  variable: "--font-big-shoulders",
  display: "swap",
  fallback: ["Arial Narrow", "sans-serif"],
});
