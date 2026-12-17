import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  DashboardOverviewQuery,
  DashboardOverviewQuerySchema,
  DashboardSearchQuery,
  DashboardSearchQuerySchema,
} from '@pl/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get dashboard overview metrics, trends, and alerts' })
  @ApiResponse({ status: 200, description: 'Dashboard overview returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(DashboardOverviewQuerySchema))
    query: DashboardOverviewQuery,
  ) {
    const data = await this.dashboardService.getOverview(
      user.userId,
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('search')
  @ApiOperation({ summary: 'Search products, parties, invoices, and purchases' })
  @ApiResponse({ status: 200, description: 'Dashboard search results returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  async search(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(DashboardSearchQuerySchema))
    query: DashboardSearchQuery,
  ) {
    const data = await this.dashboardService.search(
      user.userId,
      user.businessId,
      query,
    );
    return { ok: true, data };
  }
}
