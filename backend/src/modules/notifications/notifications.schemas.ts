import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  EmailProviderType,
  NotificationChannel,
  NotificationType,
  OutboxStatus,
} from '@prisma/client';
import { z } from 'zod';

const OTP_PATTERN =
  /(?:^|[^a-z])otp(?:$|[^a-z])|one[\s_-]?time[\s_-]?pass(?:word|code)|verification[\s_-]?code/i;

const noOtpRefine = (val: string) => !OTP_PATTERN.test(val);
const NO_OTP_MESSAGE = 'OTP-related templates, codes, or events are prohibited';

const booleanQuerySchema = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  return val;
}, z.boolean());

export const ListNotificationsQuerySchema = z.object({
  unreadOnly: booleanQuerySchema.optional(),
  archived: booleanQuerySchema.optional(),
  type: z.nativeEnum(NotificationType).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListNotificationsQuery = z.infer<
  typeof ListNotificationsQuerySchema
>;

export const MarkNotificationReadSchema = z.object({
  isRead: z.boolean().default(true),
});

export type MarkNotificationReadInput = z.infer<
  typeof MarkNotificationReadSchema
>;

export class MarkNotificationReadDto {
  @ApiPropertyOptional({ default: true })
  isRead?: boolean;
}

export const ArchiveNotificationSchema = z.object({
  isArchived: z.boolean().default(true),
});

export type ArchiveNotificationInput = z.infer<
  typeof ArchiveNotificationSchema
>;

export class ArchiveNotificationDto {
  @ApiPropertyOptional({ default: true })
  isArchived?: boolean;
}

export const UpdatePreferencesSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  categorySettings: z
    .record(
      z.string().min(1).max(60),
      z.object({
        inApp: z.boolean().optional(),
        email: z.boolean().optional(),
      }),
    )
    .optional(),
});

export type UpdatePreferencesInput = z.infer<typeof UpdatePreferencesSchema>;

export class UpdatePreferencesDto {
  @ApiPropertyOptional({ example: true })
  inAppEnabled?: boolean;

  @ApiPropertyOptional({ example: false })
  emailEnabled?: boolean;

  @ApiPropertyOptional({
    example: { SALES: { inApp: true, email: false } },
  })
  categorySettings?: Record<string, { inApp?: boolean; email?: boolean }>;
}

const templateCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(
    /^[A-Z0-9_]+$/,
    'Template code must be uppercase alphanumeric with underscores',
  )
  .refine(noOtpRefine, NO_OTP_MESSAGE);

const allowedVariablesSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[a-zA-Z0-9_]+$/, 'Variable names must be alphanumeric/underscore')
      .refine(noOtpRefine, NO_OTP_MESSAGE),
  )
  .max(30);

export const CreateTemplateSchema = z.object({
  code: templateCodeSchema,
  name: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .refine(noOtpRefine, NO_OTP_MESSAGE),
  channel: z.nativeEnum(NotificationChannel).default(NotificationChannel.BOTH),
  category: z.string().trim().min(2).max(60).default('SYSTEM'),
  subjectTemplate: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine(noOtpRefine, NO_OTP_MESSAGE),
  bodyTemplate: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .refine(noOtpRefine, NO_OTP_MESSAGE),
  allowedVariables: allowedVariablesSchema.default([]),
  isActive: z.boolean().default(true),
});

export type CreateTemplateInput = z.infer<typeof CreateTemplateSchema>;

export class CreateTemplateDto {
  @ApiProperty({ example: 'INVOICE_REMINDER_CUSTOM' })
  code!: string;

  @ApiProperty({ example: 'Custom Invoice Reminder' })
  name!: string;

  @ApiPropertyOptional({ enum: NotificationChannel, default: 'BOTH' })
  channel?: NotificationChannel;

  @ApiPropertyOptional({ example: 'SALES' })
  category?: string;

  @ApiProperty({ example: 'Reminder for Invoice {{invoiceNumber}}' })
  subjectTemplate!: string;

  @ApiProperty({
    example: 'Hello {{customerName}}, invoice {{invoiceNumber}} is due.',
  })
  bodyTemplate!: string;

  @ApiPropertyOptional({ example: ['invoiceNumber', 'customerName'] })
  allowedVariables?: string[];

  @ApiPropertyOptional({ default: true })
  isActive?: boolean;
}

export const UpdateTemplateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .refine(noOtpRefine, NO_OTP_MESSAGE)
      .optional(),
    channel: z.nativeEnum(NotificationChannel).optional(),
    category: z.string().trim().min(2).max(60).optional(),
    subjectTemplate: z
      .string()
      .trim()
      .min(1)
      .max(240)
      .refine(noOtpRefine, NO_OTP_MESSAGE)
      .optional(),
    bodyTemplate: z
      .string()
      .trim()
      .min(1)
      .max(4000)
      .refine(noOtpRefine, NO_OTP_MESSAGE)
      .optional(),
    allowedVariables: allowedVariablesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a template',
  });

export type UpdateTemplateInput = z.infer<typeof UpdateTemplateSchema>;

export class UpdateTemplateDto {
  @ApiPropertyOptional({ example: 'Updated Invoice Reminder' })
  name?: string;

  @ApiPropertyOptional({ enum: NotificationChannel })
  channel?: NotificationChannel;

  @ApiPropertyOptional({ example: 'SALES' })
  category?: string;

  @ApiPropertyOptional({ example: 'Invoice {{invoiceNumber}} updated' })
  subjectTemplate?: string;

  @ApiPropertyOptional({
    example: 'Invoice {{invoiceNumber}} for {{customerName}}.',
  })
  bodyTemplate?: string;

  @ApiPropertyOptional({ example: ['invoiceNumber', 'customerName'] })
  allowedVariables?: string[];

  @ApiPropertyOptional()
  isActive?: boolean;
}

export const ListOutboxQuerySchema = z.object({
  status: z.nativeEnum(OutboxStatus).optional(),
  channel: z.nativeEnum(NotificationChannel).optional(),
  eventType: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListOutboxQuery = z.infer<typeof ListOutboxQuerySchema>;

export const UpdateEmailConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    provider: z.nativeEnum(EmailProviderType).optional(),
    fromName: z.string().trim().min(1).max(120).optional(),
    fromEmail: z.string().trim().email().max(180).optional(),
    replyToEmail: z
      .union([z.string().trim().email().max(180), z.literal(''), z.null()])
      .transform((val) => (val === '' ? null : val))
      .optional(),
    dailyLimit: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update email config',
  });

export type UpdateEmailConfigInput = z.infer<typeof UpdateEmailConfigSchema>;

export class UpdateEmailConfigDto {
  @ApiPropertyOptional({ example: true })
  enabled?: boolean;

  @ApiPropertyOptional({ enum: EmailProviderType, example: 'SAFE_TEST' })
  provider?: EmailProviderType;

  @ApiPropertyOptional({ example: 'Lakshmi Billing Suite' })
  fromName?: string;

  @ApiPropertyOptional({ example: 'noreply@lakshmibilling.local' })
  fromEmail?: string;

  @ApiPropertyOptional({ example: 'support@lakshmibilling.local', nullable: true })
  replyToEmail?: string | null;

  @ApiPropertyOptional({ example: 100 })
  dailyLimit?: number;
}

export const SendTestNotificationSchema = z.object({
  channel: z.nativeEnum(NotificationChannel).default(NotificationChannel.IN_APP),
  recipientEmail: z.string().trim().email().max(180).optional(),
  templateCode: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine(noOtpRefine, NO_OTP_MESSAGE)
    .optional(),
  variables: z
    .record(
      z.string().min(1).max(60),
      z.union([z.string(), z.number(), z.boolean()]),
    )
    .optional(),
  title: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine(noOtpRefine, NO_OTP_MESSAGE)
    .optional(),
  body: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .refine(noOtpRefine, NO_OTP_MESSAGE)
    .optional(),
});

export type SendTestNotificationInput = z.infer<
  typeof SendTestNotificationSchema
>;

export class SendTestNotificationDto {
  @ApiPropertyOptional({ enum: NotificationChannel, default: 'IN_APP' })
  channel?: NotificationChannel;

  @ApiPropertyOptional({ example: 'owner@lakshmibilling.local' })
  recipientEmail?: string;

  @ApiPropertyOptional({ example: 'INVOICE_CREATED' })
  templateCode?: string;

  @ApiPropertyOptional({
    example: {
      invoiceNumber: 'INV-TEST-001',
      customerName: 'Demo Customer',
      totalAmount: '1250.00',
      status: 'PAID',
    },
  })
  variables?: Record<string, string | number | boolean>;

  @ApiPropertyOptional({ example: 'Test Notification' })
  title?: string;

  @ApiPropertyOptional({
    example: 'This is a test notification from Lakshmi Billing Suite.',
  })
  body?: string;
}

export const ProcessOutboxSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  recoverStaleMinutes: z.coerce.number().int().min(1).max(1440).default(5),
});

export type ProcessOutboxInput = z.infer<typeof ProcessOutboxSchema>;

export class ProcessOutboxDto {
  @ApiPropertyOptional({ default: 25 })
  limit?: number;

  @ApiPropertyOptional({ default: 5 })
  recoverStaleMinutes?: number;
}
