'use client';

import { Button, Card } from '@pl/ui';
import { Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  getGstSettings,
  updateGstSettings,
  type GstFilingFrequency,
  type GstRegistrationType,
} from '@/lib/api-client';
import { GSTIN_REGEX, INDIAN_STATE_CODES } from './gst-helpers';

export interface GstSettingsTabProps {
  isAuthenticated: boolean;
  onSettingsSaved?: () => void;
}

export function GstSettingsTab({
  isAuthenticated,
  onSettingsSaved,
}: GstSettingsTabProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [gstin, setGstin] = useState('');
  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [stateCode, setStateCode] = useState('27');
  const [registrationType, setRegistrationType] =
    useState<GstRegistrationType>('REGULAR');
  const [filingFrequency, setFilingFrequency] =
    useState<GstFilingFrequency>('MONTHLY');
  const [defaultPlaceOfSupply, setDefaultPlaceOfSupply] = useState('27');
  const [reverseChargeDefault, setReverseChargeDefault] = useState(false);
  const [compositionRate, setCompositionRate] = useState('1.00');

  const loadSettings = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getGstSettings();
      setGstin(data.gstin ?? '');
      setLegalName(data.legalName ?? '');
      setTradeName(data.tradeName ?? '');
      setStateCode(data.stateCode ?? '27');
      setRegistrationType(data.registrationType ?? 'REGULAR');
      setFilingFrequency(data.filingFrequency ?? 'MONTHLY');
      setDefaultPlaceOfSupply(
        data.defaultPlaceOfSupply ?? data.stateCode ?? '27',
      );
      setReverseChargeDefault(Boolean(data.reverseChargeDefault));
      setCompositionRate(
        data.compositionRate !== null && data.compositionRate !== undefined
          ? String(data.compositionRate)
          : '1.00',
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load GST configuration',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const normalizedGstin = gstin.trim().toUpperCase();
    if (
      registrationType !== 'UNREGISTERED' &&
      normalizedGstin &&
      !GSTIN_REGEX.test(normalizedGstin)
    ) {
      setError(
        'Invalid GSTIN format. Expected 15-character GSTIN (e.g. 27AABCU9603R1ZM).',
      );
      return;
    }

    setSaving(true);
    try {
      await updateGstSettings({
        gstin: normalizedGstin || null,
        legalName: legalName.trim() || null,
        tradeName: tradeName.trim() || null,
        stateCode: stateCode || null,
        registrationType,
        filingFrequency,
        defaultPlaceOfSupply: defaultPlaceOfSupply || stateCode || null,
        reverseChargeDefault,
        compositionRate:
          registrationType === 'COMPOSITION' && compositionRate.trim()
            ? Number(compositionRate)
            : null,
      });
      setSuccessMsg('GST configuration saved.');
      onSettingsSaved?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to save GST configuration',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <Card className="p-6 text-center text-sm text-slate-600">
        Sign in to configure your business GSTIN, state code, registration type, and filing frequency.
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-slate-900">
          GST Registration &amp; Compliance Configuration
        </h2>
        <p className="text-xs text-slate-500">
          Used for GSTR-1 B2B/B2C classification, intra/inter-state IGST vs CGST+SGST determination, and return exports.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          {successMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="gst-gstin"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              GSTIN (15 characters)
            </label>
            <input
              id="gst-gstin"
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => {
                const next = e.target.value.toUpperCase();
                setGstin(next);
                if (/^[0-9]{2}/.test(next)) {
                  const code = next.slice(0, 2);
                  if (INDIAN_STATE_CODES.some((s) => s.code === code)) {
                    setStateCode(code);
                  }
                }
              }}
              placeholder="27AABCU9603R1ZM"
              className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="gst-state-code"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Principal State Code
            </label>
            <select
              id="gst-state-code"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            >
              {INDIAN_STATE_CODES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="gst-legal-name"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Legal Name of Business
            </label>
            <input
              id="gst-legal-name"
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder="Lakshmi Enterprises Pvt Ltd"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="gst-trade-name"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Trade Name
            </label>
            <input
              id="gst-trade-name"
              type="text"
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              placeholder="Lakshmi Enterprises"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="gst-reg-type"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Registration Type
            </label>
            <select
              id="gst-reg-type"
              value={registrationType}
              onChange={(e) =>
                setRegistrationType(e.target.value as GstRegistrationType)
              }
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            >
              <option value="REGULAR">REGULAR</option>
              <option value="COMPOSITION">COMPOSITION</option>
              <option value="UNREGISTERED">UNREGISTERED</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="gst-filing-freq"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Filing Frequency
            </label>
            <select
              id="gst-filing-freq"
              value={filingFrequency}
              onChange={(e) =>
                setFilingFrequency(e.target.value as GstFilingFrequency)
              }
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            >
              <option value="MONTHLY">MONTHLY</option>
              <option value="QUARTERLY">QUARTERLY (QRMP)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="gst-default-pos"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Default Place of Supply
            </label>
            <select
              id="gst-default-pos"
              value={defaultPlaceOfSupply}
              onChange={(e) => setDefaultPlaceOfSupply(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
            >
              {INDIAN_STATE_CODES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          {registrationType === 'COMPOSITION' && (
            <div>
              <label
                htmlFor="gst-comp-rate"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Composition Tax Rate (%)
              </label>
              <input
                id="gst-comp-rate"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={compositionRate}
                onChange={(e) => setCompositionRate(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              />
            </div>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={reverseChargeDefault}
            onChange={(e) => setReverseChargeDefault(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
          />
          <span>Enable Reverse Charge Mechanism (RCM) by default on applicable inward supplies</span>
        </label>

        <div className="flex justify-end border-t border-slate-100 pt-4">
          <Button type="submit" disabled={saving || loading} className="text-xs">
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving...' : 'Save GST Settings'}</span>
          </Button>
        </div>
      </form>
    </Card>
  );
}
