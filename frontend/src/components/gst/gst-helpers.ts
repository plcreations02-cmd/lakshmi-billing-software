import type { GstFilingStatus } from '@/lib/api-client';

export type GstTabKey =
  | 'dashboard'
  | 'gstr1'
  | 'gstr3b'
  | 'reconciliation'
  | 'filings'
  | 'settings';

export const GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export interface IndianStateOption {
  code: string;
  name: string;
}

export const INDIAN_STATE_CODES: IndianStateOption[] = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

export const FILING_STATUS_TONE: Record<
  GstFilingStatus,
  'neutral' | 'blue' | 'green' | 'amber'
> = {
  DRAFT: 'neutral',
  REVIEWED: 'blue',
  FILED: 'green',
  REOPENED: 'amber',
};

export const FILING_STATUS_LABELS: Record<GstFilingStatus, string> = {
  DRAFT: 'Draft',
  REVIEWED: 'Reviewed',
  FILED: 'Filed',
  REOPENED: 'Reopened',
};

export function getCurrentMonthlyPeriodKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export interface GstPeriodOption {
  value: string;
  label: string;
  kind: 'MONTHLY' | 'QUARTERLY';
}

export function getGstPeriodOptions(): GstPeriodOption[] {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const options: GstPeriodOption[] = [];

  // Last 12 months + current month
  for (let offset = 0; offset < 12; offset++) {
    const d = new Date(currentYear, currentMonth - 1 - offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const value = `${y}-${String(m).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
    });
    options.push({ value, label: `${label} (${value})`, kind: 'MONTHLY' });
  }

  // Indian FY quarters for current and previous FY
  const fyStartYear = currentMonth >= 4 ? currentYear : currentYear - 1;
  for (const startYear of [fyStartYear, fyStartYear - 1]) {
    options.push(
      {
        value: `${startYear}-Q1`,
        label: `Q1 Apr–Jun ${startYear} (${startYear}-Q1)`,
        kind: 'QUARTERLY',
      },
      {
        value: `${startYear}-Q2`,
        label: `Q2 Jul–Sep ${startYear} (${startYear}-Q2)`,
        kind: 'QUARTERLY',
      },
      {
        value: `${startYear}-Q3`,
        label: `Q3 Oct–Dec ${startYear} (${startYear}-Q3)`,
        kind: 'QUARTERLY',
      },
      {
        value: `${startYear}-Q4`,
        label: `Q4 Jan–Mar ${startYear + 1} (${startYear}-Q4)`,
        kind: 'QUARTERLY',
      },
    );
  }

  return options;
}

export function formatGstDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function toGstNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getStateLabel(code?: string | null): string {
  if (!code) return '—';
  const found = INDIAN_STATE_CODES.find((s) => s.code === code);
  return found ? `${found.code} — ${found.name}` : code;
}
