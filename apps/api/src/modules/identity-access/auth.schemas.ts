import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';

export const RegisterOwnerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(128),
  businessName: z.string().trim().min(2).max(120).optional(),
  legalName: z.string().trim().min(2).max(150).optional(),
});

export type RegisterOwnerInput = z.infer<typeof RegisterOwnerSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export type LoginInput = z.infer<typeof LoginSchema>;

export class RegisterOwnerDto {
  @ApiProperty({ example: 'Aarav Sharma', minLength: 2, maxLength: 100 })
  name!: string;

  @ApiProperty({ example: 'aarav@lakshmibilling.in' })
  email!: string;

  @ApiProperty({ example: 'StrongPass123!', minLength: 8, maxLength: 128 })
  password!: string;

  @ApiPropertyOptional({
    example: 'Lakshmi Traders',
    minLength: 2,
    maxLength: 120,
  })
  businessName?: string;

  @ApiPropertyOptional({
    example: 'Lakshmi Traders Pvt Ltd',
    minLength: 2,
    maxLength: 150,
  })
  legalName?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'aarav@lakshmibilling.in' })
  email!: string;

  @ApiProperty({ example: 'StrongPass123!' })
  password!: string;
}
