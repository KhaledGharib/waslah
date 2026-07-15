import type { Metadata } from "next";
import { Zain, Cairo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const zain = Zain({
  subsets: ["arabic", "latin"],
  weight: ["400", "700", "800"],
  variable: "--font-zain",
  display: "swap",
});

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "600", "700"],
  variable: "--font-cairo",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "وَصلة — نفّذ أودو من الاتصال حتى الإطلاق",
  description:
    "منصة تربط قاعدة أودو، تكتشف الإصدار، وتحوّل دورة عملك إلى خطة تنفيذ جاهزة للمراجعة — دون أي مساس بكود النظام.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${zain.variable} ${cairo.variable} ${plexMono.variable}`}>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
