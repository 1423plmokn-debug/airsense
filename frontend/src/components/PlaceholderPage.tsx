import React from "react";
import { ArrowLeft, Layers } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";

interface PlaceholderPageProps {
  title: string;
  description: string;
  phaseNumber: number;
  icon: React.ReactNode;
}

export function PlaceholderPage({
  title,
  description,
  phaseNumber,
  icon,
}: PlaceholderPageProps) {
  const { t } = useI18n();

  return (
    <div className="mx-auto max-w-3xl py-8">
      <div className="eco-card rounded-3xl p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/15 to-teal-500/20 text-emerald-700 border border-emerald-500/20">
              {icon}
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 border border-indigo-200/80">
                <Layers className="h-3.5 w-3.5" />
                {t.placeholders.scheduledBadge} {phaseNumber}
              </span>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#102A31]">
                {title}
              </h1>
            </div>
          </div>

          <Link
            to="/"
            className="eco-tactile-btn inline-flex items-center gap-2 rounded-xl bg-[#102B31] px-4 py-2.5 text-xs font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t.placeholders.returnDashboard}
          </Link>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-slate-600">
          {description}
        </p>

        <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 text-xs font-medium text-slate-500">
          {t.placeholders.offlineNote}
        </div>
      </div>
    </div>
  );
}
