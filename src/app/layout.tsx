import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Ghost, Menu, X } from "lucide-react";
import Link from "next/link";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "GhostMode Audit | Business Continuity Stress Testing",
  description: "Simulate a 5-day owner absence to stress-test business continuity. Track unanswered communications and identify automation gaps before real vacations or emergencies strike.",
  keywords: ["business continuity", "automation", "SaaS", "owner absence", "workflow audit", "business resilience"],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="scroll-smooth">
      <body className={`${inter.className} antialiased bg-white text-slate-900`}>
        <Navbar />
        <main className="min-h-screen">{children}</main>
      </body>
    </html>
  );
}

function Navbar() {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-200 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2 group">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F172A] text-white transition-transform group-hover:scale-105">
            <Ghost className="h-5 w-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-[#0F172A]">
            GhostMode Audit
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          <Link href="/" className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F172A]">
            Home
          </Link>
          <Link href="/pricing" className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F172A]">
            Pricing
          </Link>
          <Link href="/dashboard" className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F172A]">
            Dashboard
          </Link>
        </nav>

        <div className="hidden md:flex items-center gap-4">
          <Link 
            href="/login" 
            className="text-sm font-medium text-slate-600 transition-colors hover:text-[#0F172A]"
          >
            Login
          </Link>
          <Link 
            href="/get-started" 
            className="rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-white transition-all hover:bg-slate-800 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#0F172A] focus:ring-offset-2"
          >
            Get Started
          </Link>
        </div>

        <div className="md:hidden">
          <input type="checkbox" id="mobile-menu-toggle" className="peer hidden" />
          <label 
            htmlFor="mobile-menu-toggle" 
            className="inline-flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A] focus:ring-offset-2 cursor-pointer"
            aria-label="Toggle navigation menu"
          >
            <Menu className="h-6 w-6 peer-checked:hidden" />
            <X className="h-6 w-6 hidden peer-checked:block" />
          </label>
          
          <div className="absolute left-0 right-0 top-16 border-b border-slate-200 bg-white shadow-lg hidden peer-checked:block">
            <div className="space-y-1 px-4 pb-4 pt-2">
              <Link href="/" className="block rounded-lg px-3 py-2 text-base font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]">
                Home
              </Link>
              <Link