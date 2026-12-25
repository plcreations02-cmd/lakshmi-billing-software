'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Badge, Button, Card } from '@pl/ui';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  Inbox,
  KeyRound,
  LogIn,
  Mail,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  archiveNotification,
  clearAccessToken,
  createNotificationTemplate,
  fetchDashboardOverview,
  fetchMyBusinesses,
  getAccessToken,
  getBusinessEmailConfig,
  getNotificationOutboxDetail,
  getNotificationPreferences,
  listMyNotifications,
  listNotificationOutbox,
  listNotificationTemplates,
  markAllNotificationsRead,
  markNotificationRead,
  processNotificationOutbox,
  retryNotificationOutbox,
  searchDashboard,
  sendTestNotification,
  updateBusinessEmailConfig,
  updateNotificationPreferences,
  updateNotificationTemplate,
  type AuthSessionResponse,
  type BusinessEmailConfigRecord,
  type BusinessMembership,
  type EmailProviderType,
  type NotificationCategoryPreference,
  type NotificationChannel,
  type NotificationOutboxRecord,
  type NotificationPreferenceRecord,
  type NotificationRecord,
  type NotificationTemplateRecord,
  type NotificationType,
  type OutboxStatus,
} from '@/lib/api-client';
import {
  NOTIFICATION_CATEGORIES,
  formatNotificationTimestamp,
  getCategoryLabel,
  getChannelLabel,
  getChannelTone,
  getDeliveryStateTone,
  getEmailHealthMeta,
  getNotificationTypeTone,
  getOutboxStatusTone,
  getProviderShortLabel,
  type NotificationsTabKey,
} from './notifications-helpers';

const TABS: Array<{
  key: NotificationsTabKey;
  label: string;
  icon: typeof Bell;
}> = [
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'preferences', label: 'Preferences', icon: Sliders },
  { key: 'templates', label: 'Templates', icon: FileCode2 },
  { key: 'outbox', label: 'Outbox & Delivery', icon: Send },
  { key: 'email', label: 'Email Setup', icon: Mail },
];

const NOTIFICATION_TYPES: NotificationType[] = [
  'INFO',
  'SUCCESS',
  'WARNING',
  'ERROR',
  'TRANSACTIONAL',
];

const OUTBOX_STATUSES: OutboxStatus[] = [
  'PENDING',
  'PROCESSING',
  'SENT',
  'FAILED',
  'DEAD_LETTER',
];

function parseTabParam(raw: string | null): NotificationsTabKey {
  if (
    raw === 'inbox' ||
    raw === 'preferences' ||
    raw === 'templates' ||
    raw === 'outbox' ||
    raw === 'email'
  ) {
    return raw;
  }
  return 'inbox';
}

export function NotificationsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseTabParam(searchParams.get('tab'));

  // Shell state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [alertCount, setAlertCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<DashboardSearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Inbox state
  const [inboxItems, setInboxItems] = useState<NotificationRecord[]>([]);
  const [inboxUnreadCount, setInboxUnreadCount] = useState(0);
  const [inboxMeta, setInboxMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'archived'>('all');
  const [inboxTypeFilter, setInboxTypeFilter] = useState<NotificationType | ''>('');
  const [inboxPage, setInboxPage] = useState(1);
  const [inboxLoading, setInboxLoading] = useState(false);

  // Preferences state
  const [preferences, setPreferences] = useState<NotificationPreferenceRecord | null>(null);
  const [prefInApp, setPrefInApp] = useState(true);
  const [prefEmail, setPrefEmail] = useState(false);
  const [prefCategories, setPrefCategories] = useState<
    Record<string, NotificationCategoryPreference>
  >({});
  const [prefLoading, setPrefLoading] = useState(false);
  const [prefSaving, setPrefSaving] = useState(false);

  // Templates state
  const [templates, setTemplates] = useState<NotificationTemplateRecord[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesForbidden, setTemplatesForbidden] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<NotificationTemplateRecord | null>(null);
  const [tplCode, setTplCode] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplChannel, setTplChannel] = useState<NotificationChannel>('BOTH');
  const [tplCategory, setTplCategory] = useState('INVOICE');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplVariablesText, setTplVariablesText] = useState('');
  const [tplIsActive, setTplIsActive] = useState(true);
  const [tplSaving, setTplSaving] = useState(false);
  const [tplFormError, setTplFormError] = useState<string | null>(null);

  // Outbox state
  const [outboxItems, setOutboxItems] = useState<NotificationOutboxRecord[]>([]);
  const [outboxSummary, setOutboxSummary] = useState<Record<OutboxStatus, number>>({
    PENDING: 0,
    PROCESSING: 0,
    SENT: 0,
    FAILED: 0,
    DEAD_LETTER: 0,
  });
  const [outboxMeta, setOutboxMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [outboxStatusFilter, setOutboxStatusFilter] = useState<OutboxStatus | ''>('');
  const [outboxChannelFilter, setOutboxChannelFilter] = useState<NotificationChannel | ''>('');
  const [outboxPage, setOutboxPage] = useState(1);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [outboxForbidden, setOutboxForbidden] = useState(false);
  const [outboxProcessing, setOutboxProcessing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [selectedOutboxDetail, setSelectedOutboxDetail] =
    useState<NotificationOutboxRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Email Setup & Test Send state
  const [emailConfig, setEmailConfig] = useState<BusinessEmailConfigRecord | null>(null);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailForbidden, setEmailForbidden] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailProvider, setEmailProvider] = useState<EmailProviderType>('SAFE_TEST');
  const [emailFromName, setEmailFromName] = useState('Lakshmi Billing Suite');
  const [emailFromEmail, setEmailFromEmail] = useState('noreply@lakshmibilling.local');
  const [emailReplyTo, setEmailReplyTo] = useState('');
  const [emailDailyLimit, setEmailDailyLimit] = useState(100);
  const [emailSaving, setEmailSaving] = useState(false);

  const [testChannel, setTestChannel] = useState<NotificationChannel>('BOTH');
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [testTitle, setTestTitle] = useState('Test Notification from Lakshmi Billing Suite');
  const [testBody, setTestBody] = useState(
    'This is a live test verifying in-app notifications, outbox tracking, and free email delivery.',
  );
  const [testSending, setTestSending] = useState(false);
  const [testResultEntries, setTestResultEntries] = useState<NotificationOutboxRecord[]>([]);

  const loadContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      return;
    }

    try {
      const [bizList, overview] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('month', targetBranchId),
      ]);
      setIsAuthenticated(true);
      setBusinesses(bizList);
      setBranches(overview.context.branches);
      const resolvedBranchId = overview.context.activeBranchId ?? targetBranchId;
      setBranchId(resolvedBranchId);
      setAlertCount(
        overview.alerts.lowStock.length +
          overview.alerts.expiringSoon.length +
          overview.alerts.paymentReminders.length,
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setUserEmail(null);
      } else {
        setBannerError(
          err instanceof ApiClientError
            ? err.message
            : 'Failed to load business context',
        );
      }
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !isAuthenticated) {
      setSearchHits([]);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void searchDashboard(q)
        .then((res) => {
          if (!cancelled) setSearchHits(res.hits);
        })
        .catch(() => {
          if (!cancelled) setSearchHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, isAuthenticated]);

  // Tab data loaders
  const loadInbox = useCallback(async () => {
    if (!isAuthenticated) return;
    setInboxLoading(true);
    try {
      const res = await listMyNotifications({
        unreadOnly: inboxFilter === 'unread' ? true : undefined,
        archived: inboxFilter === 'archived' ? true : false,
        type: inboxTypeFilter || undefined,
        page: inboxPage,
        limit: 20,
      });
      setInboxItems(res.items);
      setInboxUnreadCount(res.unreadCount);
      setInboxMeta(res.meta);
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to load notifications',
      );
    } finally {
      setInboxLoading(false);
    }
  }, [isAuthenticated, inboxFilter, inboxTypeFilter, inboxPage]);

  const loadPreferences = useCallback(async () => {
    if (!isAuthenticated) return;
    setPrefLoading(true);
    try {
      const pref = await getNotificationPreferences();
      setPreferences(pref);
      setPrefInApp(pref.inAppEnabled);
      setPrefEmail(pref.emailEnabled);
      setPrefCategories(pref.categorySettings ?? {});
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to load preferences',
      );
    } finally {
      setPrefLoading(false);
    }
  }, [isAuthenticated]);

  const loadTemplates = useCallback(async () => {
    if (!isAuthenticated) return;
    setTemplatesLoading(true);
    setTemplatesForbidden(false);
    try {
      const list = await listNotificationTemplates();
      setTemplates(list);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setTemplatesForbidden(true);
      } else {
        setBannerError(
          err instanceof ApiClientError ? err.message : 'Failed to load templates',
        );
      }
    } finally {
      setTemplatesLoading(false);
    }
  }, [isAuthenticated]);

  const loadOutbox = useCallback(async () => {
    if (!isAuthenticated) return;
    setOutboxLoading(true);
    setOutboxForbidden(false);
    try {
      const res = await listNotificationOutbox({
        status: outboxStatusFilter || undefined,
        channel: outboxChannelFilter || undefined,
        page: outboxPage,
        limit: 20,
      });
      setOutboxItems(res.items);
      setOutboxSummary(res.summary);
      setOutboxMeta(res.meta);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setOutboxForbidden(true);
      } else {
        setBannerError(
          err instanceof ApiClientError ? err.message : 'Failed to load outbox entries',
        );
      }
    } finally {
      setOutboxLoading(false);
    }
  }, [isAuthenticated, outboxStatusFilter, outboxChannelFilter, outboxPage]);

  const loadEmailConfig = useCallback(async () => {
    if (!isAuthenticated) return;
    setEmailLoading(true);
    setEmailForbidden(false);
    try {
      const cfg = await getBusinessEmailConfig();
      setEmailConfig(cfg);
      setEmailEnabled(cfg.enabled);
      setEmailProvider(cfg.provider);
      setEmailFromName(cfg.fromName);
      setEmailFromEmail(cfg.fromEmail);
      setEmailReplyTo(cfg.replyToEmail ?? '');
      setEmailDailyLimit(cfg.dailyLimit);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setEmailForbidden(true);
      } else {
        setBannerError(
          err instanceof ApiClientError ? err.message : 'Failed to load email setup',
        );
      }
    } finally {
      setEmailLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (activeTab === 'inbox') {
      void loadInbox();
    } else if (activeTab === 'preferences') {
      void loadPreferences();
    } else if (activeTab === 'templates') {
      void loadTemplates();
    } else if (activeTab === 'outbox') {
      void loadOutbox();
    } else if (activeTab === 'email') {
      void loadEmailConfig();
    }
  }, [
    isAuthenticated,
    activeTab,
    loadInbox,
    loadPreferences,
    loadTemplates,
    loadOutbox,
    loadEmailConfig,
  ]);

  const handleTabChange = (tab: NotificationsTabKey) => {
    setBannerError(null);
    setBannerSuccess(null);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.push(`/notifications?${params.toString()}`);
  };

  const handleAuthSuccess = (session: AuthSessionResponse) => {
    setAuthModalOpen(false);
    setIsAuthenticated(true);
    setUserEmail(session.user?.email ?? null);
    void loadContext();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setInboxItems([]);
    setTemplates([]);
    setOutboxItems([]);
    setEmailConfig(null);
  };

  // Inbox actions
  const handleToggleRead = async (item: NotificationRecord) => {
    setBannerError(null);
    try {
      await markNotificationRead(item.id, !item.isRead);
      await loadInbox();
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to update read status',
      );
    }
  };

  const handleMarkAllRead = async () => {
    setBannerError(null);
    try {
      const res = await markAllNotificationsRead();
      setBannerSuccess(`Marked ${res.updatedCount} notification(s) as read.`);
      await loadInbox();
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to mark all as read',
      );
    }
  };

  const handleToggleArchive = async (item: NotificationRecord) => {
    setBannerError(null);
    try {
      await archiveNotification(item.id, !item.isArchived);
      setBannerSuccess(item.isArchived ? 'Notification restored to inbox.' : 'Notification archived.');
      await loadInbox();
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to update archive state',
      );
    }
  };

  // Preferences actions
  const toggleCategoryChannel = (categoryKey: string, field: 'inApp' | 'email') => {
    setPrefCategories((prev) => {
      const current = prev[categoryKey] ?? { inApp: true, email: true };
      const currentVal = current[field] ?? true;
      return {
        ...prev,
        [categoryKey]: {
          ...current,
          [field]: !currentVal,
        },
      };
    });
  };

  const handleSavePreferences = async () => {
    setPrefSaving(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const saved = await updateNotificationPreferences({
        inAppEnabled: prefInApp,
        emailEnabled: prefEmail,
        categorySettings: prefCategories,
      });
      setPreferences(saved);
      setPrefInApp(saved.inAppEnabled);
      setPrefEmail(saved.emailEnabled);
      setPrefCategories(saved.categorySettings ?? {});
      setBannerSuccess('Notification preferences saved successfully.');
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to save preferences',
      );
    } finally {
      setPrefSaving(false);
    }
  };

  // Templates actions
  const openCreateTemplateModal = () => {
    setEditingTemplate(null);
    setTplCode('');
    setTplName('');
    setTplChannel('BOTH');
    setTplCategory('INVOICE');
    setTplSubject('');
    setTplBody('');
    setTplVariablesText('invoiceNumber, customerName');
    setTplIsActive(true);
    setTplFormError(null);
    setTemplateModalOpen(true);
  };

  const openEditTemplateModal = (tpl: NotificationTemplateRecord) => {
    setEditingTemplate(tpl);
    setTplCode(tpl.code);
    setTplName(tpl.name);
    setTplChannel(tpl.channel);
    setTplCategory(tpl.category);
    setTplSubject(tpl.subjectTemplate);
    setTplBody(tpl.bodyTemplate);
    setTplVariablesText(tpl.allowedVariables.join(', '));
    setTplIsActive(tpl.isActive);
    setTplFormError(null);
    setTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setTplSaving(true);
    setTplFormError(null);
    setBannerSuccess(null);

    const parsedVars = tplVariablesText
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);

    try {
      if (editingTemplate) {
        await updateNotificationTemplate(editingTemplate.id, {
          name: tplName.trim(),
          channel: tplChannel,
          category: tplCategory.trim(),
          subjectTemplate: tplSubject.trim(),
          bodyTemplate: tplBody.trim(),
          allowedVariables: parsedVars,
          isActive: tplIsActive,
        });
        setBannerSuccess(`Template "${editingTemplate.code}" updated.`);
      } else {
        const created = await createNotificationTemplate({
          code: tplCode.trim().toUpperCase(),
          name: tplName.trim(),
          channel: tplChannel,
          category: tplCategory.trim(),
          subjectTemplate: tplSubject.trim(),
          bodyTemplate: tplBody.trim(),
          allowedVariables: parsedVars,
          isActive: tplIsActive,
        });
        setBannerSuccess(`Template "${created.code}" created.`);
      }
      setTemplateModalOpen(false);
      await loadTemplates();
    } catch (err) {
      setTplFormError(
        err instanceof ApiClientError ? err.message : 'Failed to save template',
      );
    } finally {
      setTplSaving(false);
    }
  };

  // Outbox actions
  const handleProcessOutbox = async () => {
    setOutboxProcessing(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const result = await processNotificationOutbox({ limit: 25 });
      setBannerSuccess(
        `Outbox processed: ${result.processed} checked (${result.sent} sent, ${result.failed} failed, ${result.deadLettered} dead-letter).`,
      );
      await loadOutbox();
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to process outbox',
      );
    } finally {
      setOutboxProcessing(false);
    }
  };

  const handleRetryOutbox = async (id: string) => {
    setRetryingId(id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const updated = await retryNotificationOutbox(id);
      setBannerSuccess(
        `Retried outbox entry (${updated.eventType}) — status is now ${updated.status} (attempt ${updated.attempts}/${updated.maxAttempts}).`,
      );
      await loadOutbox();
      if (selectedOutboxDetail?.id === id) {
        setSelectedOutboxDetail(updated);
      }
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to retry outbox entry',
      );
    } finally {
      setRetryingId(null);
    }
  };

  const handleOpenOutboxDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const detail = await getNotificationOutboxDetail(id);
      setSelectedOutboxDetail(detail);
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to load outbox details',
      );
    } finally {
      setDetailLoading(false);
    }
  };

  // Email config & test send actions
  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailSaving(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const updated = await updateBusinessEmailConfig({
        enabled: emailEnabled,
        provider: emailProvider,
        fromName: emailFromName.trim(),
        fromEmail: emailFromEmail.trim(),
        replyToEmail: emailReplyTo.trim() ? emailReplyTo.trim() : null,
        dailyLimit: Number(emailDailyLimit) || 100,
      });
      setEmailConfig(updated);
      setEmailEnabled(updated.enabled);
      setEmailProvider(updated.provider);
      setEmailFromName(updated.fromName);
      setEmailFromEmail(updated.fromEmail);
      setEmailReplyTo(updated.replyToEmail ?? '');
      setEmailDailyLimit(updated.dailyLimit);
      setBannerSuccess('Email configuration saved.');
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to save email configuration',
      );
    } finally {
      setEmailSaving(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestSending(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await sendTestNotification({
        channel: testChannel,
        recipientEmail: testRecipientEmail.trim() || undefined,
        title: testTitle.trim() || undefined,
        body: testBody.trim() || undefined,
      });
      setTestResultEntries(res.outboxEntries);
      setBannerSuccess(
        `Test notification processed (${res.outboxEntries.length} outbox entry${res.outboxEntries.length === 1 ? '' : 'ies'}).`,
      );
      await loadEmailConfig();
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Failed to send test notification',
      );
    } finally {
      setTestSending(false);
    }
  };

  const activeBusiness = businesses[0];
  const businessName = activeBusiness?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900">
      <Sidebar
        activeNav="Notifications"
        onSelectNav={() => undefined}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextBranchId) => {
          setBranchId(nextBranchId);
          void loadContext(nextBranchId);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={() => {
            if (window.innerWidth < 1024) {
              setMobileMenuOpen((prev) => !prev);
            } else {
              setDesktopCollapsed((prev) => !prev);
            }
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchHits={searchHits}
          searchLoading={searchLoading}
          isAuthenticated={isAuthenticated}
          userEmail={userEmail}
          businessName={businessName}
          alertCount={alertCount}
          onPrint={() => window.print()}
          onHelpClick={() => handleTabChange('email')}
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
          onSelectSearchHit={(hit) => {
            if (hit.entityType === 'INVOICE') router.push(`/sales/${hit.id}`);
            else if (hit.entityType === 'PARTY') router.push('/customers');
            else if (hit.entityType === 'PRODUCT') router.push('/inventory');
            else if (hit.entityType === 'PURCHASE') router.push('/purchases');
            else if (hit.entityType === 'PAYMENT') router.push('/payments');
            else if (hit.entityType === 'EXPENSE') router.push('/expenses');
          }}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-5 sm:px-6">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#121212] text-[#F97316]">
                  <Bell className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    Notifications &amp; Email Centre
                  </h1>
                  <p className="text-xs text-slate-500 sm:text-sm">
                    In-app alerts, user preferences, transactional outbox, and permanent free-tier email delivery.
                  </p>
                </div>
              </div>
            </div>

            {isAuthenticated && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={inboxUnreadCount > 0 ? 'brand' : 'neutral'}>
                  {inboxUnreadCount} Unread
                </Badge>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (activeTab === 'inbox') void loadInbox();
                    else if (activeTab === 'preferences') void loadPreferences();
                    else if (activeTab === 'templates') void loadTemplates();
                    else if (activeTab === 'outbox') void loadOutbox();
                    else if (activeTab === 'email') void loadEmailConfig();
                  }}
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Refresh</span>
                </Button>
              </div>
            )}
          </div>

          {/* Tab Strip */}
          <div className="overflow-x-auto border-b border-[#E5E7EB]">
            <div
              role="tablist"
              aria-label="Notifications sections"
              className="flex min-w-max items-center gap-1 pb-2"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleTabChange(tab.key)}
                    className={
                      isActive
                        ? 'inline-flex items-center gap-2 rounded-lg bg-[#121212] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors sm:text-sm'
                        : 'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 sm:text-sm'
                    }
                  >
                    <Icon
                      className={`h-4 w-4 ${isActive ? 'text-[#F97316]' : 'text-slate-400'}`}
                    />
                    <span>{tab.label}</span>
                    {tab.key === 'inbox' && inboxUnreadCount > 0 && (
                      <span className="rounded-full bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {inboxUnreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Global Status Banners */}
          {bannerError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{bannerError}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setBannerError(null)}
                className="rounded p-0.5 hover:bg-red-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {bannerSuccess && (
            <div
              role="status"
              className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{bannerSuccess}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss success message"
                onClick={() => setBannerSuccess(null)}
                className="rounded p-0.5 hover:bg-emerald-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Unauthenticated Gate */}
          {!isAuthenticated ? (
            <Card className="p-6 sm:p-8">
              <div className="mx-auto max-w-lg text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-orange-50 text-[#F97316]">
                  <Bell className="h-6 w-6" />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-slate-900">
                  Sign in to access your Notification Centre
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Sign in or register a business account to view in-app notifications, manage personal preferences, inspect the transactional outbox, and configure free email delivery.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setAuthModalMode('login');
                      setAuthModalOpen(true);
                    }}
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Sign In</span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAuthModalMode('register');
                      setAuthModalOpen(true);
                    }}
                  >
                    <span>Register Owner / Business</span>
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <>
              {/* TAB 1: INBOX */}
              {activeTab === 'inbox' && (
                <div className="space-y-4">
                  <Card className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'unread', label: `Unread (${inboxUnreadCount})` },
                            { id: 'archived', label: 'Archived' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setInboxFilter(opt.id);
                              setInboxPage(1);
                            }}
                            className={
                              inboxFilter === opt.id
                                ? 'rounded-md bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white'
                                : 'rounded-md border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50'
                            }
                          >
                            {opt.label}
                          </button>
                        ))}

                        <select
                          aria-label="Filter by notification type"
                          value={inboxTypeFilter}
                          onChange={(e) => {
                            setInboxTypeFilter(e.target.value as NotificationType | '');
                            setInboxPage(1);
                          }}
                          className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                        >
                          <option value="">All Types</option>
                          {NOTIFICATION_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>

                      <Button
                        variant="secondary"
                        disabled={inboxUnreadCount === 0 || inboxLoading}
                        onClick={() => void handleMarkAllRead()}
                      >
                        <CheckCheck className="h-4 w-4" />
                        <span>Mark All Read</span>
                      </Button>
                    </div>
                  </Card>

                  {inboxLoading ? (
                    <Card className="p-8 text-center text-sm text-slate-500">
                      Loading notifications...
                    </Card>
                  ) : inboxItems.length === 0 ? (
                    <Card className="p-8 text-center">
                      <Inbox className="mx-auto h-8 w-8 text-slate-300" />
                      <p className="mt-2 text-sm font-medium text-slate-700">
                        No notifications found
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {inboxFilter === 'unread'
                          ? 'You are all caught up!'
                          : inboxFilter === 'archived'
                            ? 'No archived notifications yet.'
                            : 'Transactional alerts and system updates will appear here.'}
                      </p>
                    </Card>
                  ) : (
                    <div className="space-y-3">
                      {inboxItems.map((item) => (
                        <Card
                          key={item.id}
                          className={`p-4 transition-colors ${
                            !item.isRead && !item.isArchived
                              ? 'border-l-4 border-l-[#F97316] bg-white'
                              : 'bg-white'
                          }`}
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone={getNotificationTypeTone(item.type)}>
                                  {item.type}
                                </Badge>
                                <Badge tone="neutral">
                                  {getCategoryLabel(item.category)}
                                </Badge>
                                {!item.isRead && !item.isArchived && (
                                  <span className="inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-[#EA580C]">
                                    Unread
                                  </span>
                                )}
                                <span className="text-xs text-slate-400">
                                  {formatNotificationTimestamp(item.createdAt)}
                                </span>
                              </div>
                              <h3 className="text-sm font-semibold text-slate-900">
                                {item.title}
                              </h3>
                              <p className="text-sm text-slate-600">{item.body}</p>
                              {item.actionUrl && (
                                <div className="pt-1">
                                  <Link
                                    href={item.actionUrl}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:text-[#EA580C]"
                                  >
                                    <span>View Related Record</span>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Link>
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                              <Button
                                variant="secondary"
                                onClick={() => void handleToggleRead(item)}
                                className="px-2.5 py-1.5 text-xs"
                              >
                                {item.isRead ? 'Mark Unread' : 'Mark Read'}
                              </Button>
                              <Button
                                variant="ghost"
                                onClick={() => void handleToggleArchive(item)}
                                className="px-2.5 py-1.5 text-xs"
                              >
                                {item.isArchived ? (
                                  <>
                                    <ArchiveRestore className="h-3.5 w-3.5" />
                                    <span>Unarchive</span>
                                  </>
                                ) : (
                                  <>
                                    <Archive className="h-3.5 w-3.5" />
                                    <span>Archive</span>
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  )}

                  {inboxMeta.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2">
                      <p className="text-xs text-slate-500">
                        Page {inboxMeta.page} of {inboxMeta.totalPages} ({inboxMeta.total} total)
                      </p>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          disabled={inboxPage <= 1}
                          onClick={() => setInboxPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={inboxPage >= inboxMeta.totalPages}
                          onClick={() =>
                            setInboxPage((p) => Math.min(inboxMeta.totalPages, p + 1))
                          }
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: PREFERENCES */}
              {activeTab === 'preferences' && (
                <div className="space-y-4">
                  <Card className="p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          Channel Preferences
                        </h2>
                        <p className="text-xs text-slate-500">
                          Control how Lakshmi Billing Suite delivers notifications to your account.
                        </p>
                      </div>
                      <Button
                        variant="primary"
                        disabled={prefSaving || prefLoading}
                        onClick={() => void handleSavePreferences()}
                      >
                        {prefSaving ? 'Saving...' : 'Save Preferences'}
                      </Button>
                    </div>

                    {prefLoading ? (
                      <p className="mt-4 text-sm text-slate-500">Loading preferences...</p>
                    ) : (
                      <div className="mt-5 space-y-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-4">
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                In-App Notifications
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                Receive live notifications in your Notification Centre inbox.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              aria-label="In-App Notifications"
                              checked={prefInApp}
                              onChange={(e) => setPrefInApp(e.target.checked)}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                            />
                          </label>

                          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-4">
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                Email Notifications
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                Receive transactional email summaries when business email is enabled.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              aria-label="Email Notifications"
                              checked={prefEmail}
                              onChange={(e) => setPrefEmail(e.target.checked)}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                            />
                          </label>
                        </div>

                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            Per-Category Controls
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Fine-tune which billing and operational categories notify you in-app or by email.
                          </p>
                          <div className="mt-3 overflow-x-auto rounded-lg border border-[#E5E7EB]">
                            <table className="w-full min-w-[520px] text-left text-sm">
                              <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-semibold uppercase text-slate-500">
                                <tr>
                                  <th className="px-4 py-2.5">Category</th>
                                  <th className="px-4 py-2.5 text-center">In-App</th>
                                  <th className="px-4 py-2.5 text-center">Email</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                                {NOTIFICATION_CATEGORIES.map((cat) => {
                                  const setting = prefCategories[cat.key] ?? {};
                                  const inAppChecked = setting.inApp ?? true;
                                  const emailChecked = setting.email ?? true;
                                  return (
                                    <tr key={cat.key}>
                                      <td className="px-4 py-3">
                                        <p className="font-medium text-slate-900">{cat.label}</p>
                                        <p className="text-xs text-slate-500">{cat.description}</p>
                                      </td>
                                      <td className="px-4 py-3 text-center">
                                        <input
                                          type="checkbox"
                                          aria-label={`${cat.label} in-app`}
                                          checked={inAppChecked}
                                          onChange={() =>
                                            toggleCategoryChannel(cat.key, 'inApp')
                                          }
                                          className="h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                                        />
                                      </td>
                                      <td className="px-4 py-3 text-center">
                                        <input
                                          type="checkbox"
                                          aria-label={`${cat.label} email`}
                                          checked={emailChecked}
                                          onChange={() =>
                                            toggleCategoryChannel(cat.key, 'email')
                                          }
                                          className="h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {preferences?.updatedAt && (
                          <p className="text-xs text-slate-400">
                            Last updated: {formatNotificationTimestamp(preferences.updatedAt)}
                          </p>
                        )}
                      </div>
                    )}
                  </Card>
                </div>
              )}

              {/* TAB 3: TEMPLATES */}
              {activeTab === 'templates' && (
                <div className="space-y-4">
                  {templatesForbidden ? (
                    <Card className="border-amber-200 bg-amber-50 p-6">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
                        <div>
                          <h2 className="text-sm font-semibold text-amber-900">
                            403 — Manager or Admin Permission Required
                          </h2>
                          <p className="mt-1 text-xs text-amber-800">
                            Only business owners, administrators, or managers can view and edit notification templates. You can still manage your Inbox and Preferences tabs.
                          </p>
                        </div>
                      </div>
                    </Card>
                  ) : (
                    <>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h2 className="text-base font-semibold text-slate-900">
                            Notification Templates
                          </h2>
                          <p className="text-xs text-slate-500">
                            System and custom transactional templates with allow-listed variable interpolation.
                          </p>
                        </div>
                        <Button variant="primary" onClick={openCreateTemplateModal}>
                          <Plus className="h-4 w-4" />
                          <span>New Template</span>
                        </Button>
                      </div>

                      {templatesLoading ? (
                        <Card className="p-8 text-center text-sm text-slate-500">
                          Loading templates...
                        </Card>
                      ) : templates.length === 0 ? (
                        <Card className="p-8 text-center text-sm text-slate-500">
                          No templates available.
                        </Card>
                      ) : (
                        <div className="grid gap-4 md:grid-cols-2">
                          {templates.map((tpl) => (
                            <Card key={tpl.id} className="flex flex-col justify-between p-4">
                              <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate font-mono text-xs font-bold text-[#EA580C]">
                                      {tpl.code}
                                    </p>
                                    <h3 className="truncate text-sm font-semibold text-slate-900">
                                      {tpl.name}
                                    </h3>
                                  </div>
                                  <Button
                                    variant="secondary"
                                    onClick={() => openEditTemplateModal(tpl)}
                                    className="px-2.5 py-1 text-xs"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </Button>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge tone={getChannelTone(tpl.channel)}>
                                    {getChannelLabel(tpl.channel)}
                                  </Badge>
                                  <Badge tone="neutral">
                                    {getCategoryLabel(tpl.category)}
                                  </Badge>
                                  <Badge tone={tpl.isSystem ? 'blue' : 'purple'}>
                                    {tpl.isSystem ? 'System' : 'Custom'}
                                  </Badge>
                                  <Badge tone={tpl.isActive ? 'green' : 'red'}>
                                    {tpl.isActive ? 'Active' : 'Inactive'}
                                  </Badge>
                                </div>

                                <div className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs">
                                  <p className="font-semibold text-slate-700">
                                    Subject: <span className="font-normal">{tpl.subjectTemplate}</span>
                                  </p>
                                  <p className="mt-1.5 whitespace-pre-wrap text-slate-600">
                                    {tpl.bodyTemplate}
                                  </p>
                                </div>

                                {tpl.allowedVariables.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <span className="text-[11px] font-medium text-slate-500">
                                      Variables:
                                    </span>
                                    {tpl.allowedVariables.map((v) => (
                                      <span
                                        key={v}
                                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                                      >
                                        {`{{${v}}}`}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </Card>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: OUTBOX & DELIVERY */}
              {activeTab === 'outbox' && (
                <div className="space-y-4">
                  {outboxForbidden ? (
                    <Card className="border-amber-200 bg-amber-50 p-6">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
                        <div>
                          <h2 className="text-sm font-semibold text-amber-900">
                            403 — Manager or Admin Permission Required
                          </h2>
                          <p className="mt-1 text-xs text-amber-800">
                            Only business owners, administrators, or managers can inspect the transactional outbox and retry failed deliveries.
                          </p>
                        </div>
                      </div>
                    </Card>
                  ) : (
                    <>
                      {/* Status Summary Strip */}
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        {(
                          [
                            { key: 'PENDING', label: 'Pending', accent: 'text-amber-600' },
                            { key: 'PROCESSING', label: 'Processing', accent: 'text-blue-600' },
                            { key: 'SENT', label: 'Sent', accent: 'text-emerald-600' },
                            { key: 'FAILED', label: 'Failed', accent: 'text-red-600' },
                            { key: 'DEAD_LETTER', label: 'Dead Letter', accent: 'text-rose-700' },
                          ] as const
                        ).map((stat) => (
                          <Card key={stat.key} className="p-3.5">
                            <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                            <p className={`mt-1 text-2xl font-bold tabular-nums ${stat.accent}`}>
                              {outboxSummary[stat.key] ?? 0}
                            </p>
                          </Card>
                        ))}
                      </div>

                      {/* Controls */}
                      <Card className="p-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label="Filter outbox by status"
                              value={outboxStatusFilter}
                              onChange={(e) => {
                                setOutboxStatusFilter(e.target.value as OutboxStatus | '');
                                setOutboxPage(1);
                              }}
                              className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                            >
                              <option value="">All Statuses</option>
                              {OUTBOX_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>

                            <select
                              aria-label="Filter outbox by channel"
                              value={outboxChannelFilter}
                              onChange={(e) => {
                                setOutboxChannelFilter(
                                  e.target.value as NotificationChannel | '',
                                );
                                setOutboxPage(1);
                              }}
                              className="rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                            >
                              <option value="">All Channels</option>
                              <option value="IN_APP">In-App</option>
                              <option value="EMAIL">Email</option>
                              <option value="BOTH">Both</option>
                            </select>
                          </div>

                          <Button
                            variant="primary"
                            disabled={outboxProcessing}
                            onClick={() => void handleProcessOutbox()}
                          >
                            <Play className="h-4 w-4" />
                            <span>
                              {outboxProcessing ? 'Processing...' : 'Process Pending Now'}
                            </span>
                          </Button>
                        </div>
                      </Card>

                      {/* Outbox Table */}
                      <Card className="overflow-hidden">
                        {outboxLoading ? (
                          <div className="p-8 text-center text-sm text-slate-500">
                            Loading outbox entries...
                          </div>
                        ) : outboxItems.length === 0 ? (
                          <div className="p-8 text-center text-sm text-slate-500">
                            No outbox entries match the selected filter.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[780px] text-left text-xs">
                              <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                                <tr>
                                  <th className="px-4 py-3">Event &amp; Subject</th>
                                  <th className="px-4 py-3">Channel</th>
                                  <th className="px-4 py-3">Recipient</th>
                                  <th className="px-4 py-3">Status</th>
                                  <th className="px-4 py-3">Delivery State</th>
                                  <th className="px-4 py-3">Attempts</th>
                                  <th className="px-4 py-3">Last Error</th>
                                  <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                                {outboxItems.map((entry) => {
                                  const canRetry =
                                    entry.status === 'FAILED' ||
                                    entry.status === 'DEAD_LETTER';
                                  return (
                                    <tr key={entry.id} className="hover:bg-slate-50/70">
                                      <td className="px-4 py-3">
                                        <p className="font-mono text-[11px] font-semibold text-slate-900">
                                          {entry.eventType}
                                        </p>
                                        <p className="mt-0.5 max-w-[220px] truncate text-slate-500">
                                          {entry.subject}
                                        </p>
                                      </td>
                                      <td className="px-4 py-3">
                                        <Badge tone={getChannelTone(entry.channel)}>
                                          {getChannelLabel(entry.channel)}
                                        </Badge>
                                      </td>
                                      <td className="px-4 py-3 text-slate-700">
                                        {entry.recipientEmail || entry.recipientUserId || '—'}
                                      </td>
                                      <td className="px-4 py-3">
                                        <Badge tone={getOutboxStatusTone(entry.status)}>
                                          {entry.status}
                                        </Badge>
                                      </td>
                                      <td className="px-4 py-3">
                                        <Badge tone={getDeliveryStateTone(entry.deliveryState)}>
                                          {entry.deliveryState}
                                        </Badge>
                                      </td>
                                      <td className="px-4 py-3 tabular-nums font-medium text-slate-700">
                                        {entry.attempts}/{entry.maxAttempts}
                                      </td>
                                      <td className="px-4 py-3">
                                        <p
                                          className="max-w-[200px] truncate text-red-600"
                                          title={entry.lastError ?? undefined}
                                        >
                                          {entry.lastError || '—'}
                                        </p>
                                      </td>
                                      <td className="px-4 py-3 text-right">
                                        <div className="inline-flex items-center gap-1.5">
                                          <Button
                                            variant="secondary"
                                            onClick={() => void handleOpenOutboxDetail(entry.id)}
                                            className="px-2.5 py-1 text-xs"
                                          >
                                            Details
                                          </Button>
                                          {canRetry && (
                                            <Button
                                              variant="primary"
                                              disabled={retryingId === entry.id}
                                              onClick={() => void handleRetryOutbox(entry.id)}
                                              className="px-2.5 py-1 text-xs"
                                            >
                                              <RotateCcw className="h-3 w-3" />
                                              <span>
                                                {retryingId === entry.id ? 'Retrying...' : 'Retry'}
                                              </span>
                                            </Button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </Card>

                      {outboxMeta.totalPages > 1 && (
                        <div className="flex items-center justify-between pt-1">
                          <p className="text-xs text-slate-500">
                            Page {outboxMeta.page} of {outboxMeta.totalPages} ({outboxMeta.total}{' '}
                            entries)
                          </p>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="secondary"
                              disabled={outboxPage <= 1}
                              onClick={() => setOutboxPage((p) => Math.max(1, p - 1))}
                            >
                              Previous
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={outboxPage >= outboxMeta.totalPages}
                              onClick={() =>
                                setOutboxPage((p) => Math.min(outboxMeta.totalPages, p + 1))
                              }
                            >
                              Next
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 5: EMAIL SETUP */}
              {activeTab === 'email' && (
                <div className="space-y-5">
                  {emailForbidden ? (
                    <Card className="border-amber-200 bg-amber-50 p-6">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
                        <div>
                          <h2 className="text-sm font-semibold text-amber-900">
                            403 — Manager or Admin Permission Required
                          </h2>
                          <p className="mt-1 text-xs text-amber-800">
                            Only business owners, administrators, or managers can configure business email providers and send test notifications.
                          </p>
                        </div>
                      </div>
                    </Card>
                  ) : emailLoading && !emailConfig ? (
                    <Card className="p-8 text-center text-sm text-slate-500">
                      Loading email configuration...
                    </Card>
                  ) : (
                    <>
                      {/* Health & Quota Banner */}
                      {emailConfig && (
                        <Card className="p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Delivery Health:
                              </span>
                              <Badge tone={getEmailHealthMeta(emailConfig.healthStatus).tone}>
                                {emailConfig.healthStatus}
                              </Badge>
                              <Badge tone="neutral">
                                Provider: {getProviderShortLabel(emailConfig.provider)}
                              </Badge>
                              <Badge tone={emailConfig.hasProviderCredential ? 'green' : 'amber'}>
                                {emailConfig.hasProviderCredential
                                  ? 'Credential Ready'
                                  : 'Credential Not Set'}
                              </Badge>
                            </div>
                            <div className="text-xs font-medium text-slate-600">
                              Sent Today:{' '}
                              <span className="font-bold tabular-nums text-slate-900">
                                {emailConfig.sentToday} / {emailConfig.dailyLimit}
                              </span>
                            </div>
                          </div>
                          <div className="mt-3 flex items-start gap-2 rounded-md border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-600">
                            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                            <span>
                              API keys are configured strictly via server environment variables (
                              <code className="font-mono font-semibold">BREVO_API_KEY</code> or{' '}
                              <code className="font-mono font-semibold">RESEND_API_KEY</code> in{' '}
                              <code className="font-mono">.env</code>) and are never stored in the database.
                            </span>
                          </div>
                        </Card>
                      )}

                      {/* Verified Permanent Free-Tier Provider Cards */}
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">
                          Permanent Free-Tier Email Providers
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Select a verified free-tier provider or Safe Test Mode for local development.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          {(emailConfig?.availableProviders ?? []).map((prov) => {
                            const selected = emailProvider === prov.provider;
                            return (
                              <button
                                key={prov.provider}
                                type="button"
                                onClick={() => setEmailProvider(prov.provider)}
                                className={`flex flex-col justify-between rounded-lg border p-4 text-left transition-all ${
                                  selected
                                    ? 'border-[#F97316] bg-orange-50/40 ring-1 ring-[#F97316]'
                                    : 'border-[#E5E7EB] bg-white hover:border-slate-300'
                                }`}
                              >
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-semibold text-slate-900">
                                      {prov.displayName}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600">{prov.freeTierSummary}</p>
                                </div>
                                <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2">
                                  {prov.requiresApiKey ? (
                                    <Badge tone={prov.hasCredential ? 'green' : 'amber'}>
                                      {prov.envVarName}:{' '}
                                      {prov.hasCredential ? 'Configured' : 'Missing'}
                                    </Badge>
                                  ) : (
                                    <Badge tone="purple">No API Key Needed</Badge>
                                  )}
                                  {!prov.creditCardRequired && prov.isExternal && (
                                    <Badge tone="green">No Credit Card</Badge>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid gap-5 lg:grid-cols-2">
                        {/* Email Settings Form */}
                        <Card className="p-5">
                          <h2 className="text-base font-semibold text-slate-900">
                            Email Delivery Settings
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Configure sender details, provider mode, and daily safety limit.
                          </p>

                          <form onSubmit={handleSaveEmailConfig} className="mt-4 space-y-4">
                            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-3">
                              <div>
                                <p className="text-sm font-semibold text-slate-900">
                                  Enable External Email Delivery
                                </p>
                                <p className="text-xs text-slate-500">
                                  Turn on to allow outbox email dispatch using the selected provider.
                                </p>
                              </div>
                              <input
                                type="checkbox"
                                aria-label="Enable External Email Delivery"
                                checked={emailEnabled}
                                onChange={(e) => setEmailEnabled(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                              />
                            </label>

                            <div>
                              <label
                                htmlFor="email-provider-select"
                                className="block text-xs font-semibold text-slate-700"
                              >
                                Provider
                              </label>
                              <select
                                id="email-provider-select"
                                value={emailProvider}
                                onChange={(e) =>
                                  setEmailProvider(e.target.value as EmailProviderType)
                                }
                                className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                              >
                                <option value="SAFE_TEST">Safe Test Mode (Local)</option>
                                <option value="BREVO_FREE">
                                  Brevo (Permanent Free Tier — 300/day)
                                </option>
                                <option value="RESEND_FREE">
                                  Resend (Permanent Free Tier — 3,000/mo, 100/day)
                                </option>
                                <option value="DISABLED">Disabled</option>
                              </select>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="email-from-name"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  From Name
                                </label>
                                <input
                                  id="email-from-name"
                                  type="text"
                                  required
                                  value={emailFromName}
                                  onChange={(e) => setEmailFromName(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="email-from-address"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  From Email
                                </label>
                                <input
                                  id="email-from-address"
                                  type="email"
                                  required
                                  value={emailFromEmail}
                                  onChange={(e) => setEmailFromEmail(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="email-reply-to"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  Reply-To Email (Optional)
                                </label>
                                <input
                                  id="email-reply-to"
                                  type="email"
                                  placeholder="support@lakshmibilling.local"
                                  value={emailReplyTo}
                                  onChange={(e) => setEmailReplyTo(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="email-daily-limit"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  Daily Limit (1–1000)
                                </label>
                                <input
                                  id="email-daily-limit"
                                  type="number"
                                  min={1}
                                  max={1000}
                                  required
                                  value={emailDailyLimit}
                                  onChange={(e) =>
                                    setEmailDailyLimit(Number(e.target.value) || 1)
                                  }
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </div>
                            </div>

                            <div className="pt-1">
                              <Button type="submit" variant="primary" disabled={emailSaving}>
                                {emailSaving ? 'Saving...' : 'Save Email Settings'}
                              </Button>
                            </div>
                          </form>
                        </Card>

                        {/* Send Test Notification Card */}
                        <Card className="p-5">
                          <h2 className="text-base font-semibold text-slate-900">
                            Send Test Notification
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Enqueue and immediately process a test notification through the transactional outbox.
                          </p>

                          <form onSubmit={handleSendTest} className="mt-4 space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="test-channel-select"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  Channel
                                </label>
                                <select
                                  id="test-channel-select"
                                  value={testChannel}
                                  onChange={(e) =>
                                    setTestChannel(e.target.value as NotificationChannel)
                                  }
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                >
                                  <option value="IN_APP">In-App Only</option>
                                  <option value="EMAIL">Email Only</option>
                                  <option value="BOTH">Both (In-App &amp; Email)</option>
                                </select>
                              </div>
                              <div>
                                <label
                                  htmlFor="test-recipient-email"
                                  className="block text-xs font-semibold text-slate-700"
                                >
                                  Recipient Email (Optional)
                                </label>
                                <input
                                  id="test-recipient-email"
                                  type="email"
                                  placeholder="test@example.com"
                                  value={testRecipientEmail}
                                  onChange={(e) => setTestRecipientEmail(e.target.value)}
                                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                                <p className="mt-1 text-[11px] text-slate-500">
                                  Tip: Use <code className="font-mono">fail@fail.test</code> in Safe Test Mode to simulate a delivery failure.
                                </p>
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="test-title"
                                className="block text-xs font-semibold text-slate-700"
                              >
                                Title / Subject
                              </label>
                              <input
                                id="test-title"
                                type="text"
                                required
                                value={testTitle}
                                onChange={(e) => setTestTitle(e.target.value)}
                                className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="test-body"
                                className="block text-xs font-semibold text-slate-700"
                              >
                                Message Body
                              </label>
                              <textarea
                                id="test-body"
                                rows={3}
                                required
                                value={testBody}
                                onChange={(e) => setTestBody(e.target.value)}
                                className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                              />
                            </div>

                            <Button type="submit" variant="primary" disabled={testSending}>
                              <Send className="h-4 w-4" />
                              <span>{testSending ? 'Sending...' : 'Send Test Notification'}</span>
                            </Button>
                          </form>

                          {testResultEntries.length > 0 && (
                            <div className="mt-4 space-y-2 border-t border-[#E5E7EB] pt-4">
                              <p className="text-xs font-semibold text-slate-700">
                                Immediate Delivery Result
                              </p>
                              {testResultEntries.map((entry) => (
                                <div
                                  key={entry.id}
                                  className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge tone={getChannelTone(entry.channel)}>
                                      {getChannelLabel(entry.channel)}
                                    </Badge>
                                    <Badge tone={getOutboxStatusTone(entry.status)}>
                                      {entry.status}
                                    </Badge>
                                    <Badge tone={getDeliveryStateTone(entry.deliveryState)}>
                                      {entry.deliveryState}
                                    </Badge>
                                    <span className="font-mono text-[11px] text-slate-500">
                                      {entry.provider}
                                    </span>
                                  </div>
                                  {entry.lastError && (
                                    <p className="mt-1.5 text-red-600">{entry.lastError}</p>
                                  )}
                                  {entry.providerMessageId && (
                                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                                      Message ID: {entry.providerMessageId}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </Card>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Create / Edit Template Modal */}
      {templateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingTemplate ? 'Edit Notification Template' : 'New Notification Template'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-5">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editingTemplate
                  ? `Edit Template: ${editingTemplate.code}`
                  : 'Create Notification Template'}
              </h2>
              <button
                type="button"
                aria-label="Close template modal"
                onClick={() => setTemplateModalOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {tplFormError && (
              <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {tplFormError}
              </div>
            )}

            <form onSubmit={handleSaveTemplate} className="mt-4 space-y-3.5">
              {!editingTemplate && (
                <div>
                  <label
                    htmlFor="tpl-code"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Template Code (UPPERCASE_WITH_UNDERSCORES)
                  </label>
                  <input
                    id="tpl-code"
                    type="text"
                    required
                    placeholder="INVOICE_REMINDER_CUSTOM"
                    value={tplCode}
                    onChange={(e) => setTplCode(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 font-mono text-sm uppercase focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="tpl-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Display Name
                </label>
                <input
                  id="tpl-name"
                  type="text"
                  required
                  placeholder="Custom Invoice Reminder"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tpl-channel"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Channel
                  </label>
                  <select
                    id="tpl-channel"
                    value={tplChannel}
                    onChange={(e) =>
                      setTplChannel(e.target.value as NotificationChannel)
                    }
                    className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="BOTH">Both (In-App &amp; Email)</option>
                    <option value="IN_APP">In-App Only</option>
                    <option value="EMAIL">Email Only</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="tpl-category"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Category
                  </label>
                  <select
                    id="tpl-category"
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none"
                  >
                    {NOTIFICATION_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="tpl-variables"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Allowed Variables (comma-separated)
                </label>
                <input
                  id="tpl-variables"
                  type="text"
                  placeholder="invoiceNumber, customerName"
                  value={tplVariablesText}
                  onChange={(e) => setTplVariablesText(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 font-mono text-xs focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="tpl-subject"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Subject Template
                </label>
                <input
                  id="tpl-subject"
                  type="text"
                  required
                  placeholder="Reminder for Invoice {{invoiceNumber}}"
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="tpl-body"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Body Template
                </label>
                <textarea
                  id="tpl-body"
                  rows={4}
                  required
                  placeholder="Hello {{customerName}}, invoice {{invoiceNumber}} is ready."
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E7EB] px-3 py-2 text-sm focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={tplIsActive}
                  onChange={(e) => setTplIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                />
                <span>Template is active</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => setTemplateModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={tplSaving}>
                  {tplSaving
                    ? 'Saving...'
                    : editingTemplate
                      ? 'Save Changes'
                      : 'Create Template'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Outbox Attempt Details Modal */}
      {(selectedOutboxDetail || detailLoading) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Outbox Delivery Details"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Outbox Delivery Details
              </h2>
              <button
                type="button"
                aria-label="Close outbox details"
                onClick={() => setSelectedOutboxDetail(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading && !selectedOutboxDetail ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Loading attempt history...
              </p>
            ) : selectedOutboxDetail ? (
              <div className="mt-4 space-y-4 text-xs">
                <div className="grid gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 sm:grid-cols-2">
                  <div>
                    <p className="text-slate-500">Event Type</p>
                    <p className="font-mono font-semibold text-slate-900">
                      {selectedOutboxDetail.eventType}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Status &amp; Delivery State</p>
                    <div className="mt-0.5 flex flex-wrap gap-1.5">
                      <Badge tone={getOutboxStatusTone(selectedOutboxDetail.status)}>
                        {selectedOutboxDetail.status}
                      </Badge>
                      <Badge tone={getDeliveryStateTone(selectedOutboxDetail.deliveryState)}>
                        {selectedOutboxDetail.deliveryState}
                      </Badge>
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-500">Recipient</p>
                    <p className="font-medium text-slate-900">
                      {selectedOutboxDetail.recipientEmail ||
                        selectedOutboxDetail.recipientUserId ||
                        '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Attempts</p>
                    <p className="font-semibold text-slate-900">
                      {selectedOutboxDetail.attempts} / {selectedOutboxDetail.maxAttempts}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-slate-500">Subject</p>
                    <p className="font-medium text-slate-900">{selectedOutboxDetail.subject}</p>
                  </div>
                  {selectedOutboxDetail.lastError && (
                    <div className="sm:col-span-2">
                      <p className="text-slate-500">Last Error</p>
                      <p className="font-medium text-red-600">{selectedOutboxDetail.lastError}</p>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Attempt History ({selectedOutboxDetail.attemptLogs?.length ?? 0})
                  </h3>
                  {!selectedOutboxDetail.attemptLogs ||
                  selectedOutboxDetail.attemptLogs.length === 0 ? (
                    <p className="mt-2 text-slate-500">No delivery attempts recorded yet.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {selectedOutboxDetail.attemptLogs.map((attempt) => (
                        <div
                          key={attempt.id}
                          className="rounded-lg border border-[#E5E7EB] bg-white p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                Attempt #{attempt.attemptNumber}
                              </span>
                              <Badge tone={attempt.status === 'SUCCESS' ? 'green' : 'red'}>
                                {attempt.status}
                              </Badge>
                              <span className="font-mono text-slate-500">{attempt.provider}</span>
                              {attempt.httpStatus !== null && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                                  HTTP {attempt.httpStatus}
                                </span>
                              )}
                            </div>
                            <span className="text-slate-400">
                              {formatNotificationTimestamp(attempt.completedAt)}
                            </span>
                          </div>
                          {attempt.providerMessageId && (
                            <p className="mt-1 font-mono text-[11px] text-slate-600">
                              Message ID: {attempt.providerMessageId}
                            </p>
                          )}
                          {attempt.errorMessage && (
                            <p className="mt-1 text-red-600">{attempt.errorMessage}</p>
                          )}
                          {attempt.responseSummary && (
                            <pre className="mt-2 overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[11px] text-slate-100">
                              {JSON.stringify(attempt.responseSummary, null, 2)}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  {(selectedOutboxDetail.status === 'FAILED' ||
                    selectedOutboxDetail.status === 'DEAD_LETTER') && (
                    <Button
                      variant="primary"
                      disabled={retryingId === selectedOutboxDetail.id}
                      onClick={() => void handleRetryOutbox(selectedOutboxDetail.id)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry Delivery</span>
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() => setSelectedOutboxDetail(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
