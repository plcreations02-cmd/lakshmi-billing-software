# PL Creations Billing & Business Suite — Design System

## 1. Brand & Surfaces
- **Canvas**: `#F8FAFC` (primary page background), `#F1F5F9` (secondary/muted surface)
- **Sidebar**: `#121212` / `#171717` (dark navigation rail), text `#FFFFFF` (active/brand) and `#A1A1AA` (inactive/muted)
- **Primary Brand**: `#F97316` (orange-500) / `#FF6A00` (vivid action orange)
- **Cards**: `#FFFFFF`, `rounded-xl` (`12px`), `1px solid #E5E7EB`, subtle shadow (`0 1px 2px 0 rgb(0 0 0 / 0.05)`)

## 2. Semantic Status Colors
- **Green** (`#16A34A` / `#DCFCE7`): Sales, profit, paid/completed states
- **Blue** (`#2563EB` / `#DBEAFE`): Purchases, informational badges
- **Amber** (`#D97706` / `#FEF3C7`): Gross profit, pending/warning states
- **Purple** (`#7C3AED` / `#EDE9FE`): Outstanding receivables/payables
- **Red** (`#DC2626` / `#FEE2E2`): Low stock alerts, overdue, errors

## 3. Typography & Formatting
- **Font Stack**: `Inter`, `Plus Jakarta Sans`, system sans-serif
- **Numeric Discipline**: `font-variant-numeric: tabular-nums` on all amounts, quantities, and KPI figures
- **Currency**: Indian numbering & Rupee format (`Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`, `₹`)

## 4. Data Visualization (Recharts)
- **Sales Trend**: Area chart with `#F97316` stroke and vertical orange gradient fill
- **Sales by Payment Mode**: Multi-color Donut chart (Cash, UPI, Card, Bank Transfer, Credit)

## 5. Application Shell Layout
- **Left Sidebar**: Dark (`#121212`), brand lockup `PL CREATIONS®` + `Billing & Business Suite`, grouped navigation
- **Top Bar**: Global search input with `Ctrl+K` shortcut hint, primary `+ New Bill` CTA (`#F97316`), utility actions (print, notifications bell, help, profile)
- **Dashboard Grid (Target)**:
  1. 4 KPI cards (Sales, Purchases, Gross Profit, Outstanding)
  2. Main row: Sales Trend + Sales by Payment Mode + Right Alerts stack
  3. 8 Quick Actions strip
  4. Bottom row: Top Selling Products + Recent Transactions + Business Summary
- **Prompt 1 Rule**: Render only the authentic base shell and explicitly marked Prompt 1 placeholder state—never fake KPI numbers or unimplemented interactive claims.
