import React from 'react';

export function PageContainer({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-5 sm:space-y-7 ${className}`}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  icon,
  actions,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3.5 border-b border-slate-200 dark:border-slate-800 pb-4 sm:pb-6">
            <div className="space-y-1 min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                {icon}
                <span className="truncate">{title}</span>
              </h1>
              {description && (
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  {description}
                </p>
              )}
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                {actions}
              </div>
            )}
          </div>
          );
}

          export function SurfaceCard({
            children,
            className = '',
}: {
            children: React.ReactNode;
          className?: string;
}) {
  return (
          <div
            className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xs ${className}`}
          >
            {children}
          </div>
          );
}
