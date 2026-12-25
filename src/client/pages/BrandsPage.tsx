import React, { useEffect, useState } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import {
  ALL_BRAND_ACTIONS,
  ALL_LANGUAGES,
  type BrandAction,
  type BrandConfigDto,
  type SupportedLanguage,
} from '@shared/types';
import { api } from '../lib/api';

export function BrandsPage() {
  const [brands, setBrands] = useState<BrandConfigDto[]>([]);
  const [savingBrand, setSavingBrand] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api.listBrands().then((r) => setBrands(r.items)).catch(() => {});
  }, []);

  const updateLocal = (brand: string, patch: Partial<BrandConfigDto>) => {
    setBrands((prev) => prev.map((b) => (b.brand === brand ? { ...b, ...patch } : b)));
  };

  const toggleAction = (b: BrandConfigDto, act: BrandAction) => {
    const next = b.allowedActions.includes(act)
      ? b.allowedActions.filter((a) => a !== act)
      : [...b.allowedActions, act];
    if (next.length > 0) updateLocal(b.brand, { allowedActions: next });
  };

  const toggleLang = (b: BrandConfigDto, lang: SupportedLanguage) => {
    const next = b.languages.includes(lang)
      ? b.languages.filter((l) => l !== lang)
      : [...b.languages, lang];
    if (next.length > 0) updateLocal(b.brand, { languages: next });
  };

  const save = async (b: BrandConfigDto) => {
    setSavingBrand(b.brand);
    try {
      await api.saveBrand(b.brand, {
        tone: b.tone,
        allowedActions: b.allowedActions,
        languages: b.languages,
        opsContact: b.opsContact,
        reminderDelayMinutes: b.reminderDelayMinutes,
      });
      setNotice(`Saved configuration for ${b.brand}`);
      setTimeout(() => setNotice(null), 2500);
    } finally {
      setSavingBrand(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <SlidersHorizontal className="h-5 w-5 text-emerald-600" />
          Per-Brand Agent Configuration (G2)
        </h1>
        <p className="text-xs text-slate-500">
          Customize tone, allowed resolution actions, supported languages, and reminder delay per D2C brand
        </p>
      </div>

      {notice && (
        <div className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {brands.map((b) => (
          <div key={b.brand} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">{b.brand}</h2>
              <button
                onClick={() => save(b)}
                disabled={savingBrand === b.brand}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                {savingBrand === b.brand ? 'Saving...' : 'Save'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs">
                <span className="font-medium text-slate-600">Tone</span>
                <select
                  value={b.tone}
                  onChange={(e) => updateLocal(b.brand, { tone: e.target.value as BrandConfigDto['tone'] })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="warm">Warm</option>
                  <option value="concise">Concise</option>
                  <option value="formal">Formal</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="font-medium text-slate-600">Reminder Delay (min)</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={b.reminderDelayMinutes}
                  onChange={(e) =>
                    updateLocal(b.brand, { reminderDelayMinutes: Number(e.target.value) || 30 })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>

            <div className="text-xs">
              <span className="font-medium text-slate-600">Allowed Actions</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ALL_BRAND_ACTIONS.map((act) => {
                  const active = b.allowedActions.includes(act);
                  return (
                    <button
                      key={act}
                      onClick={() => toggleAction(b, act)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        active
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      {act}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-xs">
              <span className="font-medium text-slate-600">Languages</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ALL_LANGUAGES.map((lang) => {
                  const active = b.languages.includes(lang);
                  return (
                    <button
                      key={lang}
                      onClick={() => toggleLang(b, lang)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        active
                          ? 'border-sky-300 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block text-xs">
              <span className="font-medium text-slate-600">Ops Support Contact</span>
              <input
                value={b.opsContact}
                onChange={(e) => updateLocal(b.brand, { opsContact: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

