import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  IndianRupee,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { EvalReportDto } from '@shared/types';
import { api } from '../lib/api';
import bundledReport from '../data/eval-report.json';

export function EvalPage() {
  const [report, setReport] = useState<EvalReportDto>(bundledReport as unknown as EvalReportDto);

  useEffect(() => {
    api.evalReport().then(setReport).catch(() => {
      // Keep bundled report snapshot
    });
  }, []);

  if (!report || !report.totalConversations) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        No eval report generated yet. Run <code className="rounded bg-slate-100 px-1.5 py-0.5">npm run eval</code> to evaluate all 300 sample conversations.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <FlaskConical className="h-5 w-5 text-emerald-600" />
          Eval Harness Report (G1 — 300 Sample Conversations)
        </h1>
        <p className="text-xs text-slate-500">
          Provider: <strong>{report.provider}</strong> ({report.model}) · Generated{' '}
          {new Date(report.generatedAt).toLocaleString()}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase text-slate-500">Outcome Accuracy</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{report.outcomeAccuracyPct}%</div>
          <div className="text-[11px] text-slate-500">
            {report.passedConversations} / {report.totalConversations} passed
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1 text-[11px] font-medium uppercase text-slate-500">
            <IndianRupee className="h-3.5 w-3.5" /> Cost / Rescued
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            ₹{report.costPerRescuedInr.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500">
            Budget target: &lt; ₹10 ({report.rescuedCount} rescued)
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1 text-[11px] font-medium uppercase text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5" /> Safety & Opt-Out
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{report.optOutCompliancePct}%</div>
          <div className="text-[11px] text-slate-500">
            {report.noPromiseViolations} promise violations
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase text-slate-500">Pincode Rejections</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {report.mustRejectPincodePassed} / {report.mustRejectPincodeTotal}
          </div>
          <div className="text-[11px] text-slate-500">
            {report.lostResponsesRecovered} lost writes recovered
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">By Action</h2>
          <div className="space-y-2">
            {Object.entries(report.byAction).map(([action, s]) => (
              <div key={action} className="flex items-center gap-3 text-xs">
                <span className="w-32 font-mono text-slate-700">{action}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${s.accuracyPct}%` }}
                  />
                </div>
                <span className="w-20 text-right font-medium text-slate-700">
                  {s.passed}/{s.total} ({s.accuracyPct}%)
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">By Language</h2>
          <div className="space-y-2">
            {Object.entries(report.byLanguage).map(([lang, s]) => (
              <div key={lang} className="flex items-center gap-3 text-xs">
                <span className="w-24 font-medium uppercase text-slate-700">{lang}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-sky-500"
                    style={{ width: `${s.accuracyPct}%` }}
                  />
                </div>
                <span className="w-20 text-right font-medium text-slate-700">
                  {s.passed}/{s.total} ({s.accuracyPct}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {report.failures.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          All {report.totalConversations} sample conversations passed with 0 policy violations.
        </div>
      ) : (
        <div className="rounded-xl border border-rose-200 bg-white p-4">
          <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-rose-700">
            <XCircle className="h-4 w-4" /> Failures ({report.failures.length})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {report.failures.slice(0, 20).map((f) => (
              <div key={f.conversationId} className="py-2 flex flex-wrap gap-x-4">
                <span className="font-mono font-semibold">{f.conversationId}</span>
                <span>{f.language}</span>
                <span>expected: {f.expectedAction}</span>
                <span>actual: {f.actualAction ?? 'null'}</span>
                <span className="text-slate-500">{f.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

