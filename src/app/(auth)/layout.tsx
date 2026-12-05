import React from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { ThemeToggle } from '@/components/theme/ThemeProvider';
import { BrandLogo } from '@/components/ui/BrandLogo';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="wealthos-shell min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-blue-600 selection:text-white transition-colors duration-200">
      {/* Top Header */}
      <header className="px-6 py-5 border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/50 backdrop-blur-md">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 group">
            <BrandLogo
              size="lg"
              className="shadow-md group-hover:scale-105 transition-transform duration-200"
            />
            <div>
              <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                WealthOS
              </span>
              <span className="hidden sm:inline-block ml-2 text-xs font-medium uppercase tracking-wider text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/50 px-2 py-0.5 rounded-full">
                Core
              </span>
            </div>
          </Link>
          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 font-medium">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Bank-Grade 256-bit Encryption</span>
            </div>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 md:p-8">
        <div className="w-full max-w-md">
          {children}
        </div>
      </main>

      {/* Footer */}
      <footer className="px-6 py-4 border-t border-slate-200 dark:border-slate-900 text-center text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>© 2026 WealthOS. Precision Wealth Engineering.</p>
          <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
            <span>Deterministic Financial Engine</span>
            <span>•</span>
            <span>Argon2id Secured</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
