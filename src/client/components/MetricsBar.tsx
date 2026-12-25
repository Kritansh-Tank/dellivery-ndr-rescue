import React from 'react';
import {
  CheckCircle2,
  Clock,
  IndianRupee,
  MessageSquare,
  PackageX,
  TrendingUp,
} from 'lucide-react';
import type { MetricsDto } from '@shared/types';

export function MetricsBar({ metrics }: { metrics: MetricsDto | null }) {
  const cards = [
    {
      label: 'Contacted',
      value: metrics ? String(metrics.contacted) : '—',
      sub: metrics ? `${metrics.humanTakeoverActive} human active` : '',
      Icon: MessageSquare,
      accent: 'text-slate-700 bg-slate-100',
    },
    {
      label: 'Resolved',
      value: metrics ? String(metrics.resolved) : '—',
      sub: metrics ? `${metrics.handedOff} handed off` : '',
      Icon: CheckCircle2,
      accent: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Rescued %',
      value: metrics ? `${metrics.rescuedPct}%` : '—',
      sub: metrics ? `${metrics.rescued} saved shipments` : 'Target > 70%',
      Icon: TrendingUp,
      accent: 'text-teal-700 bg-teal-50',
    },
    {
      label: 'RTO %',
      value: metrics ? `${metrics.rtoPct}%` : '—',
      sub: metrics ? `${metrics.rtoCount} RTO · ${metrics.optedOut} STOP` : 'Target < 24%',
      Icon: PackageX,
      accent: 'text-rose-700 bg-rose-50',
    },
    {
      label: 'Median Resolve',
      value: metrics?.medianTimeToResolveMinutes != null ? `${metrics.medianTimeToResolveMinutes}m` : '—',
      sub: 'Target < 120m',
      Icon: Clock,
      accent: 'text-sky-700 bg-sky-50',
    },
    {
      label: '₹ / Rescued',
      value: metrics ? `₹${metrics.costPerRescuedInr.toFixed(2)}` : '—',
      sub: metrics ? `Total ₹${metrics.totalCostInr.toFixed(2)}` : 'Target < ₹10',
      Icon: IndianRupee,
      accent: 'text-amber-700 bg-amber-50',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {cards.map(({ label, value, sub, Icon, accent }) => (
        <div
          key={label}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {label}
            </span>
            <span className={`rounded-lg p-1.5 ${accent}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900">{value}</div>
          {sub ? <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div> : null}
        </div>
      ))}
    </div>
  );
}

