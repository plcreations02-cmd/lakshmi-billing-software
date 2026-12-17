import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MoneyStringSchema,
  DashboardOverviewQuerySchema,
  DashboardOverviewSchema,
  DashboardSearchQuerySchema,
} from './dashboard.js';

test('MoneyStringSchema accepts valid decimal strings and preserves precision across JSON round-trip', () => {
  const validValues = ['48650', '1482600.00', '-5200.50', '0.1234'];
  for (const val of validValues) {
    assert.equal(MoneyStringSchema.parse(val), val);
  }

  const payload = { amount: '1482600.00', adjustment: '-5200.50' };
  const roundTripped = JSON.parse(JSON.stringify(payload)) as typeof payload;
  assert.equal(MoneyStringSchema.parse(roundTripped.amount), '1482600.00');
  assert.equal(MoneyStringSchema.parse(roundTripped.adjustment), '-5200.50');
});

test('MoneyStringSchema rejects invalid strings and raw numbers', () => {
  const invalidValues: unknown[] = ['12.34567', '₹100', '', '1,000.00', 48650, null];
  for (const val of invalidValues) {
    const result = MoneyStringSchema.safeParse(val);
    assert.equal(result.success, false, `Expected ${String(val)} to fail validation`);
  }
});

test('DashboardOverviewQuerySchema defaults range to 7d and validates allowed ranges', () => {
  assert.deepEqual(DashboardOverviewQuerySchema.parse({}), { range: '7d' });

  for (const range of ['7d', '30d', 'month', 'year'] as const) {
    const parsed = DashboardOverviewQuerySchema.parse({ range, branchId: 'br_main' });
    assert.equal(parsed.range, range);
    assert.equal(parsed.branchId, 'br_main');
  }

  const invalid = DashboardOverviewQuerySchema.safeParse({ range: '90d' });
  assert.equal(invalid.success, false);
});

test('DashboardOverviewSchema parses a realistic Lakshmi Billing Suite payload and survives JSON round-trip', () => {
  const payload = {
    context: {
      businessId: 'biz_lakshmi_01',
      businessName: 'Lakshmi Traders & Distributors',
      gstin: '29AABCL1234F1Z5',
      activeBranchId: 'br_bengaluru',
      branches: [
        {
          id: 'br_bengaluru',
          name: 'Bengaluru Main',
          code: 'BLR-01',
          city: 'Bengaluru',
          isDefault: true,
          isActive: true,
        },
        {
          id: 'br_mysuru',
          name: 'Mysuru Depot',
          code: 'MYS-01',
          city: 'Mysuru',
          isDefault: false,
          isActive: true,
        },
      ],
    },
    range: '7d' as const,
    generatedAt: '2026-12-17T08:30:00.000Z',
    kpis: [
      {
        key: 'sales' as const,
        label: 'Total Sales',
        amount: '1482600.00',
        previousAmount: '1320000.00',
        changePercent: 12.32,
        trend: 'up' as const,
        subtitle: '48 invoices',
      },
      {
        key: 'purchases' as const,
        label: 'Total Purchases',
        amount: '910450.50',
        previousAmount: '895000.00',
        changePercent: 1.73,
        trend: 'up' as const,
      },
      {
        key: 'grossProfit' as const,
        label: 'Gross Profit',
        amount: '572149.50',
        changePercent: 18.4,
        trend: 'up' as const,
      },
      {
        key: 'outstanding' as const,
        label: 'Receivables',
        amount: '245800.00',
        changePercent: -4.5,
        trend: 'down' as const,
      },
    ],
    salesTrend: [
      {
        date: '2026-12-16',
        label: '16 Dec',
        sales: '215400.00',
        purchases: '128000.00',
        invoiceCount: 9,
      },
      {
        date: '2026-12-17',
        label: '17 Dec',
        sales: '184250.75',
        purchases: '95400.25',
        invoiceCount: 7,
      },
    ],
    businessSummary: {
      totalInvoices: 48,
      totalPurchases: 19,
      activeCustomers: 132,
      activeSuppliers: 24,
      totalReceivable: '245800.00',
      totalPayable: '112300.50',
      cashAndBankBalance: '684920.25',
      inventoryValue: '1930400.00',
    },
    paymentBreakdown: {
      totalAmount: '1482600.00',
      slices: [
        {
          mode: 'UPI' as const,
          label: 'UPI',
          amount: '642600.00',
          percentage: 43.34,
          transactionCount: 25,
        },
        {
          mode: 'BANK_TRANSFER' as const,
          label: 'Bank Transfer',
          amount: '540000.00',
          percentage: 36.42,
          transactionCount: 11,
        },
        {
          mode: 'CASH' as const,
          label: 'Cash',
          amount: '300000.00',
          percentage: 20.24,
          transactionCount: 12,
        },
      ],
    },
    alerts: {
      lowStock: [
        {
          productId: 'prod_01',
          sku: 'SKU-RICE-25',
          name: 'Sona Masoori Rice 25kg',
          currentQty: 4,
          reorderLevel: 15,
          unit: 'bag',
          severity: 'low_stock' as const,
        },
      ],
      expiringSoon: [
        {
          batchId: 'batch_99',
          productId: 'prod_09',
          productName: 'Cold-Pressed Groundnut Oil 1L',
          batchNumber: 'BN-2026-04',
          expiryDate: '2026-12-30',
          daysRemaining: 13,
          quantity: 18,
          unit: 'bottle',
        },
      ],
      paymentReminders: [
        {
          partyId: 'party_14',
          partyName: 'Sri Sai Supermart',
          invoiceId: 'inv_2041',
          invoiceNumber: 'INV-2026-2041',
          dueDate: '2026-12-10',
          daysOverdue: 7,
          amountDue: '48650.00',
        },
      ],
    },
    topProducts: [
      {
        productId: 'prod_01',
        sku: 'SKU-RICE-25',
        name: 'Sona Masoori Rice 25kg',
        category: 'Grains',
        quantitySold: 140,
        unit: 'bag',
        revenue: '210000.00',
      },
    ],
    recentTransactions: [
      {
        id: 'txn_1001',
        kind: 'INVOICE' as const,
        referenceNumber: 'INV-2026-2055',
        partyName: 'Annapurna Grocers',
        date: '2026-12-17T07:45:00.000Z',
        amount: '48650.00',
        paymentMode: 'UPI' as const,
        status: 'PAID' as const,
      },
    ],
  };

  const parsed = DashboardOverviewSchema.parse(payload);
  const roundTripped = DashboardOverviewSchema.parse(JSON.parse(JSON.stringify(parsed)));

  assert.deepEqual(roundTripped, parsed);
  assert.equal(roundTripped.kpis[0]?.amount, '1482600.00');
  assert.equal(roundTripped.businessSummary.cashAndBankBalance, '684920.25');
  assert.equal(roundTripped.alerts.paymentReminders[0]?.amountDue, '48650.00');
});

test('DashboardSearchQuerySchema trims q, coerces limit, and rejects empty queries', () => {
  const parsed = DashboardSearchQuerySchema.parse({
    q: '  Lakshmi  ',
    limit: '15',
  });
  assert.deepEqual(parsed, { q: 'Lakshmi', limit: 15 });

  const withDefaultLimit = DashboardSearchQuerySchema.parse({ q: 'INV-2026' });
  assert.deepEqual(withDefaultLimit, { q: 'INV-2026', limit: 10 });

  assert.equal(DashboardSearchQuerySchema.safeParse({ q: '   ' }).success, false);
  assert.equal(DashboardSearchQuerySchema.safeParse({ q: '' }).success, false);
  assert.equal(DashboardSearchQuerySchema.safeParse({ q: 'a', limit: 26 }).success, false);
});
