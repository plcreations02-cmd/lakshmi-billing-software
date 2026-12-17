import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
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
  CreatePartyDto,
  CreatePartyInput,
  CreatePartySchema,
  ListPartiesQuery,
  ListPartiesQuerySchema,
  UpdatePartyDto,
  UpdatePartyInput,
  UpdatePartySchema,
} from './parties.schemas';
import { PartiesService } from './parties.service';

@ApiTags('Parties')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/parties')
export class PartiesController {
  constructor(private readonly partiesService: PartiesService) {}

  @Get()
  @ApiOperation({ summary: 'List parties with filtering and pagination' })
  @ApiResponse({ status: 200, description: 'Parties list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  async listParties(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListPartiesQuerySchema as unknown as ZodSchema<ListPartiesQuery>,
      ),
    )
    query: ListPartiesQuery,
  ) {
    const data = await this.partiesService.listParties(user.businessId, query);
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get party details by ID' })
  @ApiParam({ name: 'id', description: 'Party ID' })
  @ApiResponse({ status: 200, description: 'Party details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Party not found' })
  async getParty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.partiesService.getParty(user.businessId, id);
    return { ok: true, data };
  }

  @Post()
  @ApiOperation({ summary: 'Create a new customer or supplier party' })
  @ApiBody({ type: CreatePartyDto })
  @ApiResponse({ status: 201, description: 'Party created successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  async createParty(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreatePartySchema as unknown as ZodSchema<CreatePartyInput>,
      ),
    )
    body: CreatePartyInput,
  ) {
    const data = await this.partiesService.createParty(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing party' })
  @ApiParam({ name: 'id', description: 'Party ID' })
  @ApiBody({ type: UpdatePartyDto })
  @ApiResponse({ status: 200, description: 'Party updated successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  @ApiResponse({ status: 404, description: 'Party not found' })
  async updateParty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdatePartySchema as unknown as ZodSchema<UpdatePartyInput>,
      ),
    )
    body: UpdatePartyInput,
  ) {
    const data = await this.partiesService.updateParty(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a party without financial transactions' })
  @ApiParam({ name: 'id', description: 'Party ID' })
  @ApiResponse({ status: 200, description: 'Party deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Party not found' })
  @ApiResponse({ status: 409, description: 'Party has existing financial transactions' })
  async deleteParty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.partiesService.deleteParty(
      user.businessId,
      user.userId,
      id,
    );
    return { ok: true, data };
  }
}
