import type { Metadata } from "next";
import { Geist, Geist_Mono, JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "./site.css";

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
  weight: ["400", "500"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: "400",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: "400",
});

const fkGrotesk = localFont({
  src: "./fonts/fkgroteskneue-medium-webfont.woff2",
  variable: "--font-fk-grotesk",
  weight: "500",
});

export const metadata: Metadata = {
  title: "Design Tweak: tweak it in the browser, your agent writes the code",
  description:
    "A dev overlay for comments, spacing and design tokens. Click any element, make the change, and send one clean prompt to your coding agent.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${geistMono.variable} ${jetbrainsMono.variable} ${fkGrotesk.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
