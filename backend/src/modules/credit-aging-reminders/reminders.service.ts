import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ReminderChannel, ReminderStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  formatMoney,
  getIstDateKey,
  getIstDayDiff,
  roundMoney,
  toDecimal,
  ZERO,
} from './credit-aging.math';
import {
  ReminderCandidatesQuery,
  ReminderHistoryQuery,
  SendReminderInput,
  UpdateReminderSettingsInput,
} from './credit-aging.schemas';

const DEFAULT_OVERDUE_INTERVALS = [1, 7, 15, 30];

function normalizeIntervals(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_OVERDUE_INTERVALS];
  }
  const nums = raw
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (nums.length === 0) {
    return [...DEFAULT_OVERDUE_INTERVALS];
  }
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService) {}

  private async verifyBranchOwnership(
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new ForbiddenException('Access denied for target branch');
    }
  }

  private async getSettingRecord(businessId: string) {
    const existing = await this.prisma.reminderSetting.findUnique({
      where: { businessId },
    });

    if (existing) {
      return {
        id: existing.id,
        businessId: existing.businessId,
        upcomingDaysBefore: existing.upcomingDaysBefore,
        overdueIntervalsDays: normalizeIntervals(existing.overdueIntervalsDays),
        defaultChannel: existing.defaultChannel,
        autoRemindersEnabled: existing.autoRemindersEnabled,
        updatedByUserId: existing.updatedByUserId,
        updatedAt: existing.updatedAt,
      };
    }

    return {
      id: null as string | null,
      businessId,
      upcomingDaysBefore: 3,
      overdueIntervalsDays: [...DEFAULT_OVERDUE_INTERVALS],
      defaultChannel: 'IN_APP' as ReminderChannel,
      autoRemindersEnabled: true,
      updatedByUserId: null as string | null,
      updatedAt: null as Date | null,
    };
  }

  private computePeriodInfo(
    dueDate: Date | null,
    today: Date,
    upcomingDaysBefore: number,
    overdueIntervalsDays: number[],
  ): {
    reminderType: 'UPCOMING' | 'OVERDUE' | null;
    daysUntilDue: number | null;
    daysOverdue: number;
    periodKey: string;
  } {
    if (!dueDate) {
      return {
        reminderType: null,
        daysUntilDue: null,
        daysOverdue: 0,
        periodKey: `MANUAL_${getIstDateKey(today)}`,
      };
    }

    const dueDateKey = getIstDateKey(dueDate);
    // daysDiff > 0 means dueDate is in the future; < 0 means overdue
    const daysUntilDue = getIstDayDiff(today, dueDate);

    if (daysUntilDue >= 0 && daysUntilDue <= upcomingDaysBefore) {
      return {
        reminderType: 'UPCOMING',
        daysUntilDue,
        daysOverdue: 0,
        periodKey: `UPCOMING_${dueDateKey}`,
      };
    }

    if (daysUntilDue < 0) {
      const daysOverdue = Math.abs(daysUntilDue);
      const matchedInterval = overdueIntervalsDays
        .filter((d) => d <= daysOverdue)
        .pop();
      const intervalTag = matchedInterval ?? daysOverdue;
      return {
        reminderType: 'OVERDUE',
        daysUntilDue: 0,
        daysOverdue,
        periodKey: `OVERDUE_${intervalTag}D_${dueDateKey}`,
      };
    }

    return {
      reminderType: null,
      daysUntilDue,
      daysOverdue: 0,
      periodKey: `MANUAL_${dueDateKey}`,
    };
  }

  async getSettings(businessId: string) {
    return this.getSettingRecord(businessId);
  }

  async updateSettings(
    businessId: string,
    actorUserId: string,
    input: UpdateReminderSettingsInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.reminderSetting.findUnique({
        where: { businessId },
      });

      const nextUpcomingDaysBefore =
        input.upcomingDaysBefore ?? existing?.upcomingDaysBefore ?? 3;
      const nextOverdueIntervalsDays = input.overdueIntervalsDays
        ? Array.from(new Set(input.overdueIntervalsDays)).sort((a, b) => a - b)
        : normalizeIntervals(existing?.overdueIntervalsDays);
      const nextDefaultChannel =
        input.defaultChannel ?? existing?.defaultChannel ?? 'IN_APP';
      const nextAutoRemindersEnabled =
        input.autoRemindersEnabled ?? existing?.autoRemindersEnabled ?? true;

      const saved = await tx.reminderSetting.upsert({
        where: { businessId },
        create: {
          businessId,
          upcomingDaysBefore: nextUpcomingDaysBefore,
          overdueIntervalsDays: nextOverdueIntervalsDays,
          defaultChannel: nextDefaultChannel,
          autoRemindersEnabled: nextAutoRemindersEnabled,
          updatedByUserId: actorUserId,
        },
        update: {
          upcomingDaysBefore: nextUpcomingDaysBefore,
          overdueIntervalsDays: nextOverdueIntervalsDays,
          defaultChannel: nextDefaultChannel,
          autoRemindersEnabled: nextAutoRemindersEnabled,
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'REMINDER_SETTINGS_UPDATED',
          entityType: 'ReminderSetting',
          entityId: saved.id,
          payload: {
            upcomingDaysBefore: saved.upcomingDaysBefore,
            overdueIntervalsDays: nextOverdueIntervalsDays,
            defaultChannel: saved.defaultChannel,
            autoRemindersEnabled: saved.autoRemindersEnabled,
          },
        },
      });

      return {
        id: saved.id,
        businessId: saved.businessId,
        upcomingDaysBefore: saved.upcomingDaysBefore,
        overdueIntervalsDays: normalizeIntervals(saved.overdueIntervalsDays),
        defaultChannel: saved.defaultChannel,
        autoRemindersEnabled: saved.autoRemindersEnabled,
        updatedByUserId: saved.updatedByUserId,
        updatedAt: saved.updatedAt,
      };
    });
  }

  async getCandidates(businessId: string, query: ReminderCandidatesQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const settings = await this.getSettingRecord(businessId);
    const today = new Date();

    const where: Prisma.SalesInvoiceWhereInput = {
      businessId,
      status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] },
      dueDate: { not: null },
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    const invoices = await this.prisma.salesInvoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        customerId: true,
        branchId: true,
        issuedAt: true,
        dueDate: true,
        totalAmount: true,
        status: true,
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        paymentAllocations: {
          where: { payment: { status: 'POSTED' } },
          select: { allocatedAmount: true },
        },
        paymentTransactions: {
          where: {
            direction: 'IN',
            status: 'POSTED',
            allocations: { none: {} },
          },
          select: { amount: true },
        },
        salesReturns: {
          where: {
            status: 'APPROVED',
            settlementType: 'CUSTOMER_CREDIT',
          },
          select: { creditAmount: true },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
    });

    const rawCandidates: Array<{
      invoiceId: string;
      invoiceNumber: string;
      partyId: string;
      partyName: string;
      partyPhone: string | null;
      partyEmail: string | null;
      branchId: string;
      branchName: string;
      dueDate: Date;
      outstandingAmount: string;
      daysUntilDue: number;
      daysOverdue: number;
      reminderType: 'UPCOMING' | 'OVERDUE';
      periodKey: string;
      suggestedChannel: ReminderChannel;
      suggestedMessage: string;
    }> = [];

    for (const inv of invoices) {
      if (!inv.dueDate) continue;

      const totalAmount = roundMoney(inv.totalAmount);
      const paidAlloc = inv.paymentAllocations.reduce(
        (sum, a) => sum.add(toDecimal(a.allocatedAmount)),
        ZERO,
      );
      const paidDirect = inv.paymentTransactions.reduce(
        (sum, t) => sum.add(toDecimal(t.amount)),
        ZERO,
      );
      const returnedCredit = inv.salesReturns.reduce(
        (sum, r) => sum.add(toDecimal(r.creditAmount)),
        ZERO,
      );
      const outstanding = roundMoney(
        Prisma.Decimal.max(
          ZERO,
          totalAmount.sub(paidAlloc).sub(paidDirect).sub(returnedCredit),
        ),
      );

      if (outstanding.lte(ZERO)) {
        continue;
      }

      const periodInfo = this.computePeriodInfo(
        inv.dueDate,
        today,
        settings.upcomingDaysBefore,
        settings.overdueIntervalsDays,
      );

      if (!periodInfo.reminderType) {
        continue;
      }
      if (query.type !== 'ALL' && periodInfo.reminderType !== query.type) {
        continue;
      }

      const formattedOutstanding = formatMoney(outstanding);
      const dueDateKey = getIstDateKey(inv.dueDate);
      const suggestedMessage =
        periodInfo.reminderType === 'OVERDUE'
          ? `Payment reminder: Invoice ${inv.invoiceNumber} for INR ${formattedOutstanding} was due on ${dueDateKey} (${periodInfo.daysOverdue} day(s) overdue).`
          : `Upcoming payment reminder: Invoice ${inv.invoiceNumber} for INR ${formattedOutstanding} is due on ${dueDateKey}.`;

      rawCandidates.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyId: inv.customer.id,
        partyName: inv.customer.name,
        partyPhone: inv.customer.phone,
        partyEmail: inv.customer.email,
        branchId: inv.branch.id,
        branchName: inv.branch.name,
        dueDate: inv.dueDate,
        outstandingAmount: formattedOutstanding,
        daysUntilDue: periodInfo.daysUntilDue ?? 0,
        daysOverdue: periodInfo.daysOverdue,
        reminderType: periodInfo.reminderType,
        periodKey: periodInfo.periodKey,
        suggestedChannel: settings.defaultChannel,
        suggestedMessage,
      });
    }

    const candidateInvoiceIds = rawCandidates.map((c) => c.invoiceId);
    const existingReminders =
      candidateInvoiceIds.length === 0
        ? []
        : await this.prisma.paymentReminder.findMany({
            where: {
              businessId,
              invoiceId: { in: candidateInvoiceIds },
            },
            select: {
              invoiceId: true,
              periodKey: true,
            },
          });

    const sentSet = new Set(
      existingReminders.map((r) => `${r.invoiceId}::${r.periodKey}`),
    );

    const candidates = rawCandidates.map((c) => ({
      ...c,
      alreadySentForPeriod: sentSet.has(`${c.invoiceId}::${c.periodKey}`),
    }));

    return {
      settings,
      candidates,
    };
  }

  async sendReminder(
    businessId: string,
    actorUserId: string,
    input: SendReminderInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [party, invoice, settings] = await Promise.all([
        tx.party.findFirst({
          where: { id: input.partyId, businessId },
        }),
        tx.salesInvoice.findFirst({
          where: { id: input.invoiceId, businessId },
          include: {
            paymentAllocations: {
              where: { payment: { status: 'POSTED' } },
              select: { allocatedAmount: true },
            },
            paymentTransactions: {
              where: {
                direction: 'IN',
                status: 'POSTED',
                allocations: { none: {} },
              },
              select: { amount: true },
            },
            salesReturns: {
              where: {
                status: 'APPROVED',
                settlementType: 'CUSTOMER_CREDIT',
              },
              select: { creditAmount: true },
            },
          },
        }),
        this.getSettingRecord(businessId),
      ]);

      if (!party) {
        throw new NotFoundException('Customer not found');
      }
      if (!invoice || invoice.customerId !== party.id) {
        throw new NotFoundException('Sales invoice not found for customer');
      }
      if (invoice.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot send reminder for a cancelled invoice',
        );
      }

      const totalAmount = roundMoney(invoice.totalAmount);
      const paidAlloc = invoice.paymentAllocations.reduce(
        (sum, a) => sum.add(toDecimal(a.allocatedAmount)),
        ZERO,
      );
      const paidDirect = invoice.paymentTransactions.reduce(
        (sum, t) => sum.add(toDecimal(t.amount)),
        ZERO,
      );
      const returnedCredit = invoice.salesReturns.reduce(
        (sum, r) => sum.add(toDecimal(r.creditAmount)),
        ZERO,
      );
      const outstanding = roundMoney(
        Prisma.Decimal.max(
          ZERO,
          totalAmount.sub(paidAlloc).sub(paidDirect).sub(returnedCredit),
        ),
      );

      if (outstanding.lte(ZERO)) {
        throw new BadRequestException(
          'Cannot send reminder for an invoice with zero outstanding balance',
        );
      }

      const now = new Date();
      const channel = input.channel ?? settings.defaultChannel;
      const periodInfo = this.computePeriodInfo(
        invoice.dueDate,
        now,
        settings.upcomingDaysBefore,
        settings.overdueIntervalsDays,
      );
      const periodKey = input.periodKey ?? periodInfo.periodKey;

      const existing = await tx.paymentReminder.findUnique({
        where: {
          businessId_invoiceId_periodKey: {
            businessId,
            invoiceId: invoice.id,
            periodKey,
          },
        },
      });

      if (existing) {
        throw new ConflictException(
          `A reminder has already been recorded for invoice ${invoice.invoiceNumber} and period ${periodKey}`,
        );
      }

      let status: ReminderStatus = 'RECORDED';
      let recipient: string | null = null;
      let failureReason: string | null = null;
      let sentAt: Date | null = now;

      const baseMessage =
        input.message ??
        `Payment reminder for invoice ${invoice.invoiceNumber} (Outstanding: INR ${formatMoney(outstanding)})`;

      let finalMessage = baseMessage;

      if (channel === 'IN_APP') {
        recipient = party.name;
        status = 'RECORDED';
      } else if (channel === 'EMAIL') {
        if (!party.email) {
          status = 'FAILED';
          failureReason = 'Customer email address is missing';
          sentAt = null;
        } else {
          recipient = party.email;
          status = 'RECORDED';
          finalMessage = `${baseMessage} [Logged in-app; no external EMAIL gateway configured]`;
        }
      } else {
        if (!party.phone) {
          status = 'FAILED';
          failureReason = `Customer phone number is missing for ${channel}`;
          sentAt = null;
        } else {
          recipient = party.phone;
          status = 'RECORDED';
          finalMessage = `${baseMessage} [Logged in-app; no external ${channel} gateway configured]`;
        }
      }

      const reminder = await tx.paymentReminder.create({
        data: {
          businessId,
          branchId: invoice.branchId,
          partyId: party.id,
          invoiceId: invoice.id,
          channel,
          status,
          recipient,
          periodKey,
          dueDateSnapshot: invoice.dueDate,
          outstandingSnapshot: outstanding,
          message: finalMessage,
          failureReason,
          sentAt,
          createdByUserId: actorUserId,
        },
        include: {
          party: {
            select: { id: true, name: true, phone: true, email: true },
          },
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              totalAmount: true,
              status: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PAYMENT_REMINDER_RECORDED',
          entityType: 'PaymentReminder',
          entityId: reminder.id,
          payload: {
            partyId: party.id,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            channel,
            status,
            periodKey,
            outstandingSnapshot: formatMoney(outstanding),
            failureReason,
          },
        },
      });

      return {
        id: reminder.id,
        businessId: reminder.businessId,
        branchId: reminder.branchId,
        partyId: reminder.partyId,
        invoiceId: reminder.invoiceId,
        channel: reminder.channel,
        status: reminder.status,
        recipient: reminder.recipient,
        periodKey: reminder.periodKey,
        dueDateSnapshot: reminder.dueDateSnapshot,
        outstandingSnapshot: formatMoney(reminder.outstandingSnapshot),
        message: reminder.message,
        failureReason: reminder.failureReason,
        sentAt: reminder.sentAt,
        createdAt: reminder.createdAt,
        party: reminder.party,
        invoice: reminder.invoice
          ? {
              ...reminder.invoice,
              totalAmount: formatMoney(reminder.invoice.totalAmount),
            }
          : null,
      };
    });
  }

  async getHistory(businessId: string, query: ReminderHistoryQuery) {
    const where: Prisma.PaymentReminderWhereInput = {
      businessId,
    };

    if (query.partyId) where.partyId = query.partyId;
    if (query.invoiceId) where.invoiceId = query.invoiceId;
    if (query.status) where.status = query.status;
    if (query.channel) where.channel = query.channel;
    if (query.search) {
      where.OR = [
        { message: { contains: query.search, mode: 'insensitive' } },
        { periodKey: { contains: query.search, mode: 'insensitive' } },
        { party: { name: { contains: query.search, mode: 'insensitive' } } },
        {
          invoice: {
            invoiceNumber: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, records] = await Promise.all([
      this.prisma.paymentReminder.count({ where }),
      this.prisma.paymentReminder.findMany({
        where,
        include: {
          party: {
            select: { id: true, name: true, phone: true, email: true },
          },
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              totalAmount: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: records.map((r) => ({
        id: r.id,
        businessId: r.businessId,
        branchId: r.branchId,
        partyId: r.partyId,
        invoiceId: r.invoiceId,
        channel: r.channel,
        status: r.status,
        recipient: r.recipient,
        periodKey: r.periodKey,
        dueDateSnapshot: r.dueDateSnapshot,
        outstandingSnapshot: formatMoney(r.outstandingSnapshot),
        message: r.message,
        failureReason: r.failureReason,
        sentAt: r.sentAt,
        createdAt: r.createdAt,
        party: r.party,
        invoice: r.invoice
          ? {
              ...r.invoice,
              totalAmount: formatMoney(r.invoice.totalAmount),
            }
          : null,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }
}
