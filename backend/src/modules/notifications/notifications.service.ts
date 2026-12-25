import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  EmailProviderType,
  NotificationChannel,
  NotificationType,
  OutboxStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  FREE_EMAIL_PROVIDER_METADATA,
  getProviderCredentialStatus,
  resolveEmailAdapter,
} from './email-adapters';
import {
  CreateTemplateInput,
  ListNotificationsQuery,
  ListOutboxQuery,
  ProcessOutboxInput,
  SendTestNotificationInput,
  UpdateEmailConfigInput,
  UpdatePreferencesInput,
  UpdateTemplateInput,
} from './notifications.schemas';
import {
  assertNoOtpContent,
  computeNextRetryAt,
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderTemplate,
  TemplateVariableValue,
  validateTemplatePlaceholders,
} from './notifications.util';

export interface EnqueueNotificationEventParams {
  businessId: string;
  branchId?: string | null;
  recipientUserId?: string | null;
  recipientEmail?: string | null;
  channel: NotificationChannel;
  eventType: string;
  templateCode?: string | null;
  notificationType?: NotificationType;
  category?: string;
  subject: string;
  body: string;
  variables?: Record<string, TemplateVariableValue>;
  actionUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  idempotencyKey: string;
  createdByUserId?: string | null;
  bypassPreferences?: boolean;
  tx?: Prisma.TransactionClient;
}

type CategoryPreferenceMap = Record<
  string,
  { inApp?: boolean; email?: boolean }
>;

function parseCategorySettings(value: Prisma.JsonValue | null | undefined): CategoryPreferenceMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as unknown as CategoryPreferenceMap;
}

function parseAllowedVariables(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function getStartOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  );
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private workerTimer: NodeJS.Timeout | null = null;
  private isWorkerTickRunning = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    const isTestEnv =
      process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);
    if (isTestEnv) {
      return;
    }

    const intervalMs = 15000;
    this.workerTimer = setInterval(() => {
      if (this.isWorkerTickRunning) {
        return;
      }
      this.isWorkerTickRunning = true;
      void this.processPendingOutbox({ limit: 25, recoverStaleMinutes: 5 })
        .catch((err) => {
          this.logger.warn(
            `Outbox background tick failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        })
        .finally(() => {
          this.isWorkerTickRunning = false;
        });
    }, intervalMs);

    this.workerTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.workerTimer) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
  }

  // ---------------------------------------------------------------------------
  // In-App Notification Centre (User-scoped)
  // ---------------------------------------------------------------------------

  async listMyNotifications(
    businessId: string,
    userId: string,
    query: ListNotificationsQuery,
  ) {
    const where: Prisma.NotificationWhereInput = {
      businessId,
      recipientUserId: userId,
      isArchived: query.archived ?? false,
    };

    if (query.unreadOnly) {
      where.isRead = false;
    }
    if (query.type) {
      where.type = query.type;
    }
    if (query.category) {
      where.category = query.category;
    }

    const skip = (query.page - 1) * query.limit;

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: {
          businessId,
          recipientUserId: userId,
          isArchived: false,
          isRead: false,
        },
      }),
    ]);

    return {
      items,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      unreadCount,
    };
  }

  async getUnreadCount(businessId: string, userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: {
        businessId,
        recipientUserId: userId,
        isArchived: false,
        isRead: false,
      },
    });
    return { unreadCount };
  }

  async markRead(
    businessId: string,
    userId: string,
    notificationId: string,
    isRead: boolean,
  ) {
    const existing = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        businessId,
        recipientUserId: userId,
      },
    });

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    return this.prisma.notification.update({
      where: { id: existing.id },
      data: {
        isRead,
        readAt: isRead ? new Date() : null,
      },
    });
  }

  async markAllRead(businessId: string, userId: string) {
    const now = new Date();
    const result = await this.prisma.notification.updateMany({
      where: {
        businessId,
        recipientUserId: userId,
        isArchived: false,
        isRead: false,
      },
      data: {
        isRead: true,
        readAt: now,
      },
    });

    return { updatedCount: result.count };
  }

  async archiveNotification(
    businessId: string,
    userId: string,
    notificationId: string,
    isArchived: boolean,
  ) {
    const existing = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        businessId,
        recipientUserId: userId,
      },
    });

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    return this.prisma.notification.update({
      where: { id: existing.id },
      data: {
        isArchived,
        archivedAt: isArchived ? new Date() : null,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // User Preferences
  // ---------------------------------------------------------------------------

  async getMyPreferences(businessId: string, userId: string) {
    const pref = await this.prisma.notificationPreference.findUnique({
      where: {
        businessId_userId: {
          businessId,
          userId,
        },
      },
    });

    if (!pref) {
      return {
        id: null,
        businessId,
        userId,
        inAppEnabled: true,
        emailEnabled: false,
        categorySettings: {},
        updatedAt: null,
      };
    }

    return {
      id: pref.id,
      businessId: pref.businessId,
      userId: pref.userId,
      inAppEnabled: pref.inAppEnabled,
      emailEnabled: pref.emailEnabled,
      categorySettings: parseCategorySettings(pref.categorySettings),
      updatedAt: pref.updatedAt,
    };
  }

  async updateMyPreferences(
    businessId: string,
    userId: string,
    input: UpdatePreferencesInput,
  ) {
    const existing = await this.prisma.notificationPreference.findUnique({
      where: {
        businessId_userId: {
          businessId,
          userId,
        },
      },
    });

    const mergedCategories: CategoryPreferenceMap = {
      ...parseCategorySettings(existing?.categorySettings),
      ...(input.categorySettings ?? {}),
    };

    const saved = await this.prisma.notificationPreference.upsert({
      where: {
        businessId_userId: {
          businessId,
          userId,
        },
      },
      create: {
        businessId,
        userId,
        inAppEnabled: input.inAppEnabled ?? true,
        emailEnabled: input.emailEnabled ?? false,
        categorySettings: mergedCategories as unknown as Prisma.InputJsonValue,
      },
      update: {
        ...(input.inAppEnabled !== undefined
          ? { inAppEnabled: input.inAppEnabled }
          : {}),
        ...(input.emailEnabled !== undefined
          ? { emailEnabled: input.emailEnabled }
          : {}),
        ...(input.categorySettings !== undefined
          ? {
              categorySettings:
                mergedCategories as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });

    return {
      id: saved.id,
      businessId: saved.businessId,
      userId: saved.userId,
      inAppEnabled: saved.inAppEnabled,
      emailEnabled: saved.emailEnabled,
      categorySettings: parseCategorySettings(saved.categorySettings),
      updatedAt: saved.updatedAt,
    };
  }

  // ---------------------------------------------------------------------------
  // Templates (Manager / Admin)
  // ---------------------------------------------------------------------------

  async ensureDefaultTemplates(businessId: string): Promise<void> {
    await this.prisma.notificationTemplate.createMany({
      data: DEFAULT_NOTIFICATION_TEMPLATES.map((tpl) => ({
        businessId,
        code: tpl.code,
        name: tpl.name,
        channel: tpl.channel,
        category: tpl.category,
        subjectTemplate: tpl.subjectTemplate,
        bodyTemplate: tpl.bodyTemplate,
        allowedVariables: tpl.allowedVariables as unknown as Prisma.InputJsonValue,
        isSystem: true,
        isActive: true,
      })),
      skipDuplicates: true,
    });
  }

  async listTemplates(businessId: string) {
    await this.ensureDefaultTemplates(businessId);
    const items = await this.prisma.notificationTemplate.findMany({
      where: { businessId },
      orderBy: [{ isSystem: 'desc' }, { code: 'asc' }],
    });

    return items.map((item) => ({
      ...item,
      allowedVariables: parseAllowedVariables(item.allowedVariables),
    }));
  }

  async createTemplate(
    businessId: string,
    actorUserId: string,
    input: CreateTemplateInput,
  ) {
    assertNoOtpContent(input.code, 'code');
    assertNoOtpContent(input.name, 'name');
    assertNoOtpContent(input.subjectTemplate, 'subjectTemplate');
    assertNoOtpContent(input.bodyTemplate, 'bodyTemplate');

    validateTemplatePlaceholders(
      input.subjectTemplate,
      input.allowedVariables,
      'subjectTemplate',
    );
    validateTemplatePlaceholders(
      input.bodyTemplate,
      input.allowedVariables,
      'bodyTemplate',
    );

    const existing = await this.prisma.notificationTemplate.findUnique({
      where: {
        businessId_code: {
          businessId,
          code: input.code,
        },
      },
    });

    if (existing) {
      throw new ConflictException(
        `Notification template with code "${input.code}" already exists`,
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const tpl = await tx.notificationTemplate.create({
        data: {
          businessId,
          code: input.code,
          name: input.name,
          channel: input.channel,
          category: input.category,
          subjectTemplate: input.subjectTemplate,
          bodyTemplate: input.bodyTemplate,
          allowedVariables: input.allowedVariables as unknown as Prisma.InputJsonValue,
          isSystem: false,
          isActive: input.isActive,
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'NOTIFICATION_TEMPLATE_CREATED',
          entityType: 'NotificationTemplate',
          entityId: tpl.id,
          payload: {
            code: tpl.code,
            channel: tpl.channel,
            category: tpl.category,
          },
        },
      });

      return tpl;
    });

    return {
      ...created,
      allowedVariables: parseAllowedVariables(created.allowedVariables),
    };
  }

  async updateTemplate(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateTemplateInput,
  ) {
    const existing = await this.prisma.notificationTemplate.findFirst({
      where: { id, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Notification template not found');
    }

    const nextName = input.name ?? existing.name;
    const nextSubject = input.subjectTemplate ?? existing.subjectTemplate;
    const nextBody = input.bodyTemplate ?? existing.bodyTemplate;
    const nextAllowedVariables =
      input.allowedVariables ?? parseAllowedVariables(existing.allowedVariables);

    assertNoOtpContent(nextName, 'name');
    assertNoOtpContent(nextSubject, 'subjectTemplate');
    assertNoOtpContent(nextBody, 'bodyTemplate');

    validateTemplatePlaceholders(
      nextSubject,
      nextAllowedVariables,
      'subjectTemplate',
    );
    validateTemplatePlaceholders(
      nextBody,
      nextAllowedVariables,
      'bodyTemplate',
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const tpl = await tx.notificationTemplate.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.channel !== undefined ? { channel: input.channel } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.subjectTemplate !== undefined
            ? { subjectTemplate: input.subjectTemplate }
            : {}),
          ...(input.bodyTemplate !== undefined
            ? { bodyTemplate: input.bodyTemplate }
            : {}),
          ...(input.allowedVariables !== undefined
            ? {
                allowedVariables:
                  input.allowedVariables as unknown as Prisma.InputJsonValue,
              }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'NOTIFICATION_TEMPLATE_UPDATED',
          entityType: 'NotificationTemplate',
          entityId: tpl.id,
          payload: {
            code: tpl.code,
            channel: tpl.channel,
            isActive: tpl.isActive,
          },
        },
      });

      return tpl;
    });

    return {
      ...updated,
      allowedVariables: parseAllowedVariables(updated.allowedVariables),
    };
  }

  // ---------------------------------------------------------------------------
  // Transactional Outbox Enqueue & Worker
  // ---------------------------------------------------------------------------

  async enqueueEvent(params: EnqueueNotificationEventParams) {
    assertNoOtpContent(params.eventType, 'eventType');
    if (params.templateCode) {
      assertNoOtpContent(params.templateCode, 'templateCode');
    }
    assertNoOtpContent(params.subject, 'subject');
    assertNoOtpContent(params.body, 'body');

    const db = params.tx ?? this.prisma;
    const category = params.category ?? 'SYSTEM';
    const notificationType =
      params.notificationType ?? NotificationType.TRANSACTIONAL;

    let resolvedSubject = params.subject;
    let resolvedBody = params.body;

    if (params.templateCode && params.variables) {
      const tpl = await db.notificationTemplate.findUnique({
        where: {
          businessId_code: {
            businessId: params.businessId,
            code: params.templateCode,
          },
        },
      });

      if (tpl && tpl.isActive) {
        const allowed = parseAllowedVariables(tpl.allowedVariables);
        resolvedSubject = renderTemplate(
          tpl.subjectTemplate,
          params.variables,
          allowed,
          { htmlEscape: false },
        );
        resolvedBody = renderTemplate(
          tpl.bodyTemplate,
          params.variables,
          allowed,
          { htmlEscape: false },
        );
      }
    }

    // Determine target channels, respecting user preferences when recipientUserId is set
    let wantInApp =
      params.channel === NotificationChannel.IN_APP ||
      params.channel === NotificationChannel.BOTH;
    let wantEmail =
      params.channel === NotificationChannel.EMAIL ||
      params.channel === NotificationChannel.BOTH;

    if (params.recipientUserId && !params.bypassPreferences) {
      const pref = await db.notificationPreference.findUnique({
        where: {
          businessId_userId: {
            businessId: params.businessId,
            userId: params.recipientUserId,
          },
        },
      });

      if (pref) {
        const catSettings = parseCategorySettings(pref.categorySettings)[category];
        const inAppAllowed =
          pref.inAppEnabled && (catSettings?.inApp !== undefined ? catSettings.inApp : true);
        const emailAllowed =
          pref.emailEnabled && (catSettings?.email !== undefined ? catSettings.email : true);

        if (!inAppAllowed) {
          wantInApp = false;
        }
        if (!emailAllowed) {
          wantEmail = false;
        }
      } else {
        // Default preference: inAppEnabled=true, emailEnabled=false
        if (!params.recipientEmail) {
          wantEmail = false;
        } else if (params.channel === NotificationChannel.BOTH) {
          wantEmail = false;
        }
      }
    }

    const targets: Array<{
      channel: NotificationChannel;
      idempotencyKey: string;
      provider: string;
    }> = [];

    if (params.channel === NotificationChannel.BOTH) {
      if (wantInApp && params.recipientUserId) {
        targets.push({
          channel: NotificationChannel.IN_APP,
          idempotencyKey: `${params.idempotencyKey}:in_app`,
          provider: 'IN_APP',
        });
      }
      if (wantEmail && params.recipientEmail) {
        targets.push({
          channel: NotificationChannel.EMAIL,
          idempotencyKey: `${params.idempotencyKey}:email`,
          provider: 'EMAIL',
        });
      }
    } else if (params.channel === NotificationChannel.IN_APP) {
      if (wantInApp && params.recipientUserId) {
        targets.push({
          channel: NotificationChannel.IN_APP,
          idempotencyKey: params.idempotencyKey,
          provider: 'IN_APP',
        });
      }
    } else if (params.channel === NotificationChannel.EMAIL) {
      if (wantEmail && params.recipientEmail) {
        targets.push({
          channel: NotificationChannel.EMAIL,
          idempotencyKey: params.idempotencyKey,
          provider: 'EMAIL',
        });
      }
    }

    const results = [];
    for (const target of targets) {
      const existing = await db.notificationOutbox.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId: params.businessId,
            idempotencyKey: target.idempotencyKey,
          },
        },
      });

      if (existing) {
        results.push(existing);
        continue;
      }

      try {
        const created = await db.notificationOutbox.create({
          data: {
            businessId: params.businessId,
            branchId: params.branchId ?? null,
            recipientUserId: params.recipientUserId ?? null,
            recipientEmail: params.recipientEmail ?? null,
            channel: target.channel,
            eventType: params.eventType,
            templateCode: params.templateCode ?? null,
            notificationType,
            category,
            subject: resolvedSubject,
            body: resolvedBody,
            actionUrl: params.actionUrl ?? null,
            entityType: params.entityType ?? null,
            entityId: params.entityId ?? null,
            payload: (params.variables ?? null) as unknown as Prisma.InputJsonValue,
            idempotencyKey: target.idempotencyKey,
            status: OutboxStatus.PENDING,
            provider: target.provider,
            deliveryState: 'QUEUED',
            createdByUserId: params.createdByUserId ?? null,
          },
        });
        results.push(created);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const raceExisting = await db.notificationOutbox.findUnique({
            where: {
              businessId_idempotencyKey: {
                businessId: params.businessId,
                idempotencyKey: target.idempotencyKey,
              },
            },
          });
          if (raceExisting) {
            results.push(raceExisting);
            continue;
          }
        }
        throw error;
      }
    }

    return results;
  }

  async processPendingOutbox(options?: {
    businessId?: string;
    limit?: number;
    recoverStaleMinutes?: number;
    workerId?: string;
  }) {
    const now = new Date();
    const limit = options?.limit ?? 25;
    const recoverStaleMinutes = options?.recoverStaleMinutes ?? 5;
    const workerId = options?.workerId ?? `worker-${crypto.randomUUID().slice(0, 8)}`;

    const staleCutoff = new Date(now.getTime() - recoverStaleMinutes * 60 * 1000);
    const recovered = await this.prisma.notificationOutbox.updateMany({
      where: {
        ...(options?.businessId ? { businessId: options.businessId } : {}),
        status: OutboxStatus.PROCESSING,
        lockedAt: { lt: staleCutoff },
      },
      data: {
        status: OutboxStatus.PENDING,
        lockedAt: null,
        lockedBy: null,
        lastError: 'Recovered from stale worker lock',
      },
    });

    const candidates = await this.prisma.notificationOutbox.findMany({
      where: {
        ...(options?.businessId ? { businessId: options.businessId } : {}),
        OR: [
          { status: OutboxStatus.PENDING },
          {
            status: OutboxStatus.FAILED,
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
        ],
      },
      orderBy: [{ createdAt: 'asc' }],
      take: limit,
    });

    let processed = 0;
    let sent = 0;
    let failed = 0;
    let deadLettered = 0;

    for (const candidate of candidates) {
      const claim = await this.prisma.notificationOutbox.updateMany({
        where: {
          id: candidate.id,
          status: { in: [OutboxStatus.PENDING, OutboxStatus.FAILED] },
        },
        data: {
          status: OutboxStatus.PROCESSING,
          lockedAt: now,
          lockedBy: workerId,
        },
      });

      if (claim.count === 0) {
        continue;
      }

      processed += 1;
      const outcome = await this.deliverClaimedEntry(candidate);
      if (outcome === OutboxStatus.SENT) {
        sent += 1;
      } else if (outcome === OutboxStatus.DEAD_LETTER) {
        deadLettered += 1;
      } else {
        failed += 1;
      }
    }

    return {
      recoveredStale: recovered.count,
      processed,
      sent,
      failed,
      deadLettered,
    };
  }

  private async deliverClaimedEntry(entry: {
    id: string;
    businessId: string;
    branchId: string | null;
    recipientUserId: string | null;
    recipientEmail: string | null;
    channel: NotificationChannel;
    eventType: string;
    notificationType: NotificationType;
    category: string;
    subject: string;
    body: string;
    actionUrl: string | null;
    entityType: string | null;
    entityId: string | null;
    payload: Prisma.JsonValue | null;
    attempts: number;
    maxAttempts: number;
  }): Promise<OutboxStatus> {
    const startedAt = new Date();
    const attemptNumber = entry.attempts + 1;

    if (entry.channel === NotificationChannel.IN_APP) {
      if (!entry.recipientUserId) {
        return this.recordFailedAttempt({
          entry,
          attemptNumber,
          provider: 'IN_APP',
          startedAt,
          errorMessage: 'Missing recipientUserId for IN_APP notification',
        });
      }

      const completedAt = new Date();
      await this.prisma.$transaction(async (tx) => {
        const createdNotification = await tx.notification.create({
          data: {
            businessId: entry.businessId,
            branchId: entry.branchId,
            recipientUserId: entry.recipientUserId!,
            type: entry.notificationType,
            category: entry.category,
            title: entry.subject,
            body: entry.body,
            actionUrl: entry.actionUrl,
            entityType: entry.entityType,
            entityId: entry.entityId,
            metadata: {
              eventType: entry.eventType,
              outboxId: entry.id,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.notificationAttempt.create({
          data: {
            businessId: entry.businessId,
            outboxId: entry.id,
            attemptNumber,
            provider: 'IN_APP',
            status: 'SUCCESS',
            httpStatus: 200,
            providerMessageId: createdNotification.id,
            responseSummary: {
              notificationId: createdNotification.id,
            } as unknown as Prisma.InputJsonValue,
            startedAt,
            completedAt,
          },
        });

        await tx.notificationOutbox.update({
          where: { id: entry.id },
          data: {
            status: OutboxStatus.SENT,
            provider: 'IN_APP',
            deliveryState: 'PROVIDER_ACCEPTED',
            providerMessageId: createdNotification.id,
            providerResponse: {
              notificationId: createdNotification.id,
            } as unknown as Prisma.InputJsonValue,
            attempts: attemptNumber,
            sentAt: completedAt,
            nextRetryAt: null,
            lockedAt: null,
            lockedBy: null,
            lastError: null,
          },
        });
      });

      return OutboxStatus.SENT;
    }

    // EMAIL channel
    const config = await this.prisma.businessEmailConfig.findUnique({
      where: { businessId: entry.businessId },
    });

    const effectiveEnabled = config?.enabled ?? false;
    const effectiveProvider = config?.provider ?? EmailProviderType.SAFE_TEST;
    const effectiveFromName = config?.fromName ?? 'Lakshmi Billing Suite';
    const effectiveFromEmail = config?.fromEmail ?? 'noreply@lakshmibilling.local';
    const effectiveReplyTo = config?.replyToEmail ?? null;
    const effectiveDailyLimit = config?.dailyLimit ?? 100;

    if (!effectiveEnabled || effectiveProvider === EmailProviderType.DISABLED) {
      return this.recordFailedAttempt({
        entry,
        attemptNumber,
        provider: effectiveProvider,
        startedAt,
        errorMessage: 'External email delivery is disabled for this business',
      });
    }

    if (!entry.recipientEmail?.trim()) {
      return this.recordFailedAttempt({
        entry,
        attemptNumber,
        provider: effectiveProvider,
        startedAt,
        errorMessage: 'Missing recipientEmail for EMAIL notification',
      });
    }

    const startOfToday = getStartOfUtcDay(startedAt);
    const sentToday = await this.prisma.notificationOutbox.count({
      where: {
        businessId: entry.businessId,
        channel: NotificationChannel.EMAIL,
        status: OutboxStatus.SENT,
        sentAt: { gte: startOfToday },
      },
    });

    if (sentToday >= effectiveDailyLimit) {
      return this.recordFailedAttempt({
        entry,
        attemptNumber,
        provider: effectiveProvider,
        startedAt,
        errorMessage: `Daily email limit (${effectiveDailyLimit}) reached for this business`,
      });
    }

    const adapter = resolveEmailAdapter(effectiveProvider);
    const result = await adapter.send({
      fromName: effectiveFromName,
      fromEmail: effectiveFromEmail,
      replyToEmail: effectiveReplyTo,
      toEmail: entry.recipientEmail.trim(),
      subject: entry.subject,
      textBody: entry.body,
    });

    const completedAt = new Date();

    if (result.accepted) {
      await this.prisma.$transaction(async (tx) => {
        await tx.notificationAttempt.create({
          data: {
            businessId: entry.businessId,
            outboxId: entry.id,
            attemptNumber,
            provider: effectiveProvider,
            status: 'SUCCESS',
            httpStatus: result.httpStatus ?? 200,
            providerMessageId: result.providerMessageId ?? null,
            responseSummary: (result.responseSummary ?? null) as unknown as Prisma.InputJsonValue,
            startedAt,
            completedAt,
          },
        });

        await tx.notificationOutbox.update({
          where: { id: entry.id },
          data: {
            status: OutboxStatus.SENT,
            provider: effectiveProvider,
            deliveryState: result.deliveryState,
            providerMessageId: result.providerMessageId ?? null,
            providerResponse: (result.responseSummary ?? null) as unknown as Prisma.InputJsonValue,
            attempts: attemptNumber,
            sentAt: completedAt,
            nextRetryAt: null,
            lockedAt: null,
            lockedBy: null,
            lastError: null,
          },
        });
      });

      return OutboxStatus.SENT;
    }

    return this.recordFailedAttempt({
      entry,
      attemptNumber,
      provider: effectiveProvider,
      startedAt,
      httpStatus: result.httpStatus,
      responseSummary: result.responseSummary,
      errorMessage: result.errorMessage ?? 'Email delivery failed',
    });
  }

  private async recordFailedAttempt(params: {
    entry: {
      id: string;
      businessId: string;
      maxAttempts: number;
    };
    attemptNumber: number;
    provider: string;
    startedAt: Date;
    httpStatus?: number;
    responseSummary?: Record<string, unknown>;
    errorMessage: string;
  }): Promise<OutboxStatus> {
    const completedAt = new Date();
    const isDeadLetter = params.attemptNumber >= params.entry.maxAttempts;
    const nextStatus = isDeadLetter
      ? OutboxStatus.DEAD_LETTER
      : OutboxStatus.FAILED;
    const nextRetryAt = isDeadLetter
      ? null
      : computeNextRetryAt(params.attemptNumber, completedAt);

    await this.prisma.$transaction(async (tx) => {
      await tx.notificationAttempt.create({
        data: {
          businessId: params.entry.businessId,
          outboxId: params.entry.id,
          attemptNumber: params.attemptNumber,
          provider: params.provider,
          status: 'FAILED',
          httpStatus: params.httpStatus ?? null,
          responseSummary: (params.responseSummary ?? null) as unknown as Prisma.InputJsonValue,
          errorMessage: params.errorMessage,
          startedAt: params.startedAt,
          completedAt,
        },
      });

      await tx.notificationOutbox.update({
        where: { id: params.entry.id },
        data: {
          status: nextStatus,
          provider: params.provider,
          deliveryState: isDeadLetter ? 'DEAD_LETTER' : 'FAILED',
          providerResponse: (params.responseSummary ?? null) as unknown as Prisma.InputJsonValue,
          attempts: params.attemptNumber,
          nextRetryAt,
          lockedAt: null,
          lockedBy: null,
          lastError: params.errorMessage,
        },
      });
    });

    return nextStatus;
  }

  // ---------------------------------------------------------------------------
  // Outbox Monitoring & Manual Retry (Manager / Admin)
  // ---------------------------------------------------------------------------

  async listOutbox(businessId: string, query: ListOutboxQuery) {
    const where: Prisma.NotificationOutboxWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }
    if (query.channel) {
      where.channel = query.channel;
    }
    if (query.eventType) {
      where.eventType = query.eventType;
    }

    const skip = (query.page - 1) * query.limit;

    const [items, total, grouped] = await Promise.all([
      this.prisma.notificationOutbox.findMany({
        where,
        include: {
          attemptLogs: {
            orderBy: { attemptNumber: 'desc' },
            take: 5,
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.notificationOutbox.count({ where }),
      this.prisma.notificationOutbox.groupBy({
        by: ['status'],
        where: { businessId },
        _count: { _all: true },
      }),
    ]);

    const summary: Record<OutboxStatus, number> = {
      PENDING: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
      DEAD_LETTER: 0,
    };

    for (const row of grouped) {
      summary[row.status] = row._count._all;
    }

    return {
      items,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      summary,
    };
  }

  async getOutboxDetail(businessId: string, id: string) {
    const entry = await this.prisma.notificationOutbox.findFirst({
      where: { id, businessId },
      include: {
        attemptLogs: {
          orderBy: { attemptNumber: 'asc' },
        },
      },
    });

    if (!entry) {
      throw new NotFoundException('Notification outbox entry not found');
    }

    return entry;
  }

  async retryOutboxEntry(
    businessId: string,
    actorUserId: string,
    id: string,
  ) {
    const existing = await this.prisma.notificationOutbox.findFirst({
      where: { id, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Notification outbox entry not found');
    }

    if (
      existing.status !== OutboxStatus.FAILED &&
      existing.status !== OutboxStatus.DEAD_LETTER
    ) {
      throw new BadRequestException(
        `Only FAILED or DEAD_LETTER outbox entries can be retried (current status: ${existing.status})`,
      );
    }

    const now = new Date();
    const nextMaxAttempts = Math.max(existing.maxAttempts, existing.attempts + 1);

    await this.prisma.$transaction(async (tx) => {
      await tx.notificationOutbox.update({
        where: { id: existing.id },
        data: {
          status: OutboxStatus.PENDING,
          deliveryState: 'QUEUED',
          nextRetryAt: now,
          lockedAt: null,
          lockedBy: null,
          maxAttempts: nextMaxAttempts,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'NOTIFICATION_OUTBOX_RETRIED',
          entityType: 'NotificationOutbox',
          entityId: existing.id,
          payload: {
            previousStatus: existing.status,
            attempts: existing.attempts,
            nextMaxAttempts,
          },
        },
      });
    });

    await this.processPendingOutbox({ businessId, limit: 10 });
    return this.getOutboxDetail(businessId, existing.id);
  }

  async triggerProcessOutbox(businessId: string, input: ProcessOutboxInput) {
    return this.processPendingOutbox({
      businessId,
      limit: input.limit,
      recoverStaleMinutes: input.recoverStaleMinutes,
    });
  }

  // ---------------------------------------------------------------------------
  // Email Configuration & Test Dispatch (Manager / Admin)
  // ---------------------------------------------------------------------------

  async getEmailConfig(businessId: string) {
    const existing = await this.prisma.businessEmailConfig.findUnique({
      where: { businessId },
    });

    const config = {
      id: existing?.id ?? null,
      businessId,
      enabled: existing?.enabled ?? false,
      provider: existing?.provider ?? EmailProviderType.SAFE_TEST,
      fromName: existing?.fromName ?? 'Lakshmi Billing Suite',
      fromEmail: existing?.fromEmail ?? 'noreply@lakshmibilling.local',
      replyToEmail: existing?.replyToEmail ?? null,
      dailyLimit: existing?.dailyLimit ?? 100,
      updatedAt: existing?.updatedAt ?? null,
    };

    const hasProviderCredential = getProviderCredentialStatus(config.provider);
    const providerMeta = FREE_EMAIL_PROVIDER_METADATA[config.provider];

    const sentToday = await this.prisma.notificationOutbox.count({
      where: {
        businessId,
        channel: NotificationChannel.EMAIL,
        status: OutboxStatus.SENT,
        sentAt: { gte: getStartOfUtcDay(new Date()) },
      },
    });

    let healthStatus:
      | 'READY_SAFE_TEST'
      | 'READY_PROVIDER'
      | 'MISSING_CREDENTIALS'
      | 'DISABLED';

    if (!config.enabled || config.provider === EmailProviderType.DISABLED) {
      healthStatus = 'DISABLED';
    } else if (config.provider === EmailProviderType.SAFE_TEST) {
      healthStatus = 'READY_SAFE_TEST';
    } else if (hasProviderCredential) {
      healthStatus = 'READY_PROVIDER';
    } else {
      healthStatus = 'MISSING_CREDENTIALS';
    }

    return {
      ...config,
      hasProviderCredential,
      providerMeta,
      availableProviders: Object.values(FREE_EMAIL_PROVIDER_METADATA).map(
        (meta) => ({
          ...meta,
          hasCredential: getProviderCredentialStatus(meta.provider),
        }),
      ),
      sentToday,
      healthStatus,
    };
  }

  async updateEmailConfig(
    businessId: string,
    actorUserId: string,
    input: UpdateEmailConfigInput,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const saved = await tx.businessEmailConfig.upsert({
        where: { businessId },
        create: {
          businessId,
          enabled: input.enabled ?? false,
          provider: input.provider ?? EmailProviderType.SAFE_TEST,
          fromName: input.fromName ?? 'Lakshmi Billing Suite',
          fromEmail: input.fromEmail ?? 'noreply@lakshmibilling.local',
          replyToEmail: input.replyToEmail ?? null,
          dailyLimit: input.dailyLimit ?? 100,
          updatedByUserId: actorUserId,
        },
        update: {
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.provider !== undefined ? { provider: input.provider } : {}),
          ...(input.fromName !== undefined ? { fromName: input.fromName } : {}),
          ...(input.fromEmail !== undefined ? { fromEmail: input.fromEmail } : {}),
          ...(input.replyToEmail !== undefined
            ? { replyToEmail: input.replyToEmail }
            : {}),
          ...(input.dailyLimit !== undefined
            ? { dailyLimit: input.dailyLimit }
            : {}),
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'EMAIL_CONFIG_UPDATED',
          entityType: 'BusinessEmailConfig',
          entityId: saved.id,
          payload: {
            enabled: saved.enabled,
            provider: saved.provider,
            fromName: saved.fromName,
            fromEmail: saved.fromEmail,
            dailyLimit: saved.dailyLimit,
          },
        },
      });
    });

    return this.getEmailConfig(businessId);
  }

  async sendTestNotification(
    businessId: string,
    actorUserId: string,
    actorEmail: string,
    input: SendTestNotificationInput,
  ) {
    let subject = input.title ?? 'Test Notification from Lakshmi Billing Suite';
    let body =
      input.body ??
      'This is a test notification verifying your notification centre and free email configuration.';
    let category = 'SYSTEM';

    if (input.templateCode) {
      await this.ensureDefaultTemplates(businessId);
      const tpl = await this.prisma.notificationTemplate.findUnique({
        where: {
          businessId_code: {
            businessId,
            code: input.templateCode,
          },
        },
      });
      if (!tpl) {
        throw new NotFoundException(
          `Notification template "${input.templateCode}" not found`,
        );
      }
      const allowed = parseAllowedVariables(tpl.allowedVariables);
      const vars = input.variables ?? {};
      subject = renderTemplate(tpl.subjectTemplate, vars, allowed, {
        htmlEscape: false,
      });
      body = renderTemplate(tpl.bodyTemplate, vars, allowed, {
        htmlEscape: false,
      });
      category = tpl.category;
    }

    const recipientEmail = input.recipientEmail ?? actorEmail;
    const idempotencyKey = `test-notification-${crypto.randomUUID()}`;

    const enqueued = await this.enqueueEvent({
      businessId,
      recipientUserId: actorUserId,
      recipientEmail,
      channel: input.channel,
      eventType: input.templateCode ?? 'TEST_NOTIFICATION',
      templateCode: input.templateCode ?? null,
      notificationType: NotificationType.INFO,
      category,
      subject,
      body,
      idempotencyKey,
      createdByUserId: actorUserId,
      bypassPreferences: true,
    });

    await this.processPendingOutbox({ businessId, limit: 10 });

    const outboxIds = enqueued.map((item) => item.id);
    const processedEntries = await this.prisma.notificationOutbox.findMany({
      where: {
        businessId,
        id: { in: outboxIds },
      },
      include: {
        attemptLogs: {
          orderBy: { attemptNumber: 'asc' },
        },
      },
    });

    return {
      outboxEntries: processedEntries,
    };
  }
}
