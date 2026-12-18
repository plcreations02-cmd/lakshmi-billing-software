import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodSchema } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import {
  AgingPayablesQuery,
  AgingPayablesQuerySchema,
  AgingReceivablesQuery,
  AgingReceivablesQuerySchema,
} from './credit-aging.schemas';
import { AgingService } from './aging.service';

@ApiTags('Aging')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/aging')
export class AgingController {
  constructor(private readonly agingService: AgingService) {}

  @Get('receivables')
  @ApiOperation({
    summary: 'Get accounts receivable aging report with 5 IST buckets',
  })
  @ApiResponse({ status: 200, description: 'Receivables aging returned' })
  async getReceivables(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        AgingReceivablesQuerySchema as unknown as ZodSchema<AgingReceivablesQuery>,
      ),
    )
    query: AgingReceivablesQuery,
  ) {
    const data = await this.agingService.getReceivablesAging(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('payables')
  @ApiOperation({
    summary: 'Get accounts payable aging report with 5 IST buckets',
  })
  @ApiResponse({ status: 200, description: 'Payables aging returned' })
  async getPayables(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        AgingPayablesQuerySchema as unknown as ZodSchema<AgingPayablesQuery>,
      ),
    )
    query: AgingPayablesQuery,
  ) {
    const data = await this.agingService.getPayablesAging(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }
}
