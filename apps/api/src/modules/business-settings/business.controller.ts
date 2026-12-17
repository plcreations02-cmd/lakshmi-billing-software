import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { BusinessService } from './business.service';

@ApiTags('Businesses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/businesses')
export class BusinessController {
  constructor(private readonly businessService: BusinessService) {}

  @Get('me')
  @ApiOperation({ summary: 'List businesses the authenticated user belongs to' })
  @ApiResponse({ status: 200, description: 'Businesses returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getMyBusinesses(@CurrentUser() user: AuthenticatedUser) {
    const memberships = await this.businessService.getMyBusinesses(user.userId);
    return {
      ok: true,
      data: memberships,
    };
  }

  @Get(':businessId')
  @UseGuards(BusinessScopeGuard)
  @ApiOperation({ summary: 'Get details for a business the user belongs to' })
  @ApiParam({ name: 'businessId', description: 'Target business ID' })
  @ApiResponse({ status: 200, description: 'Business details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business' })
  async getBusinessById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    const business = await this.businessService.getBusinessById(
      user.userId,
      businessId,
    );
    return {
      ok: true,
      data: business,
    };
  }
}
