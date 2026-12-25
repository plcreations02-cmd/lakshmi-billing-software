import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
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
  CancelChallanDto,
  CancelChallanInput,
  CancelChallanSchema,
  ConvertQuotationDto,
  ConvertQuotationInput,
  ConvertQuotationSchema,
  CreateChallanDto,
  CreateChallanInput,
  CreateChallanSchema,
  CreateProformaDto,
  CreateProformaInput,
  CreateProformaSchema,
  CreateQuotationDto,
  CreateQuotationInput,
  CreateQuotationSchema,
  ListChallansQuery,
  ListChallansQuerySchema,
  ListProformasQuery,
  ListProformasQuerySchema,
  ListQuotationsQuery,
  ListQuotationsQuerySchema,
  RecordChallanDeliveryDto,
  RecordChallanDeliveryInput,
  RecordChallanDeliverySchema,
  UpdateProformaDto,
  UpdateProformaInput,
  UpdateProformaSchema,
  UpdateProformaStatusDto,
  UpdateProformaStatusInput,
  UpdateProformaStatusSchema,
  UpdateQuotationDto,
  UpdateQuotationInput,
  UpdateQuotationSchema,
  UpdateQuotationStatusDto,
  UpdateQuotationStatusInput,
  UpdateQuotationStatusSchema,
} from './sales-documents.schemas';
import { SalesDocumentsService } from './sales-documents.service';

@ApiTags('Sales Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/sales')
export class SalesDocumentsController {
  constructor(private readonly service: SalesDocumentsService) {}

  // =========================================================================
  // QUOTATIONS
  // =========================================================================

  @Post('quotations')
  @ApiOperation({ summary: 'Create a sales quotation' })
  @ApiBody({ type: CreateQuotationDto })
  @ApiResponse({ status: 201, description: 'Quotation created successfully' })
  async createQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreateQuotationSchema as unknown as ZodSchema<CreateQuotationInput>,
      ),
    )
    body: CreateQuotationInput,
  ) {
    const data = await this.service.createQuotation(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('quotations')
  @ApiOperation({ summary: 'List sales quotations with search and filters' })
  @ApiResponse({ status: 200, description: 'Quotations list returned' })
  async listQuotations(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListQuotationsQuerySchema as unknown as ZodSchema<ListQuotationsQuery>,
      ),
    )
    query: ListQuotationsQuery,
  ) {
    const data = await this.service.listQuotations(user.businessId, query);
    return { ok: true, data };
  }

  @Get('quotations/:id')
  @ApiOperation({ summary: 'Get full quotation details' })
  @ApiParam({ name: 'id', description: 'Quotation ID' })
  @ApiResponse({ status: 200, description: 'Quotation details returned' })
  async getQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.service.getQuotation(user.businessId, id);
    return { ok: true, data };
  }

  @Patch('quotations/:id')
  @ApiOperation({ summary: 'Update a DRAFT or SENT quotation' })
  @ApiParam({ name: 'id', description: 'Quotation ID' })
  @ApiBody({ type: UpdateQuotationDto })
  @ApiResponse({ status: 200, description: 'Quotation updated successfully' })
  async updateQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateQuotationSchema as unknown as ZodSchema<UpdateQuotationInput>,
      ),
    )
    body: UpdateQuotationInput,
  ) {
    const data = await this.service.updateQuotation(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post('quotations/:id/duplicate')
  @ApiOperation({ summary: 'Duplicate an existing quotation into a new DRAFT' })
  @ApiParam({ name: 'id', description: 'Source Quotation ID' })
  @ApiResponse({
    status: 201,
    description: 'Quotation duplicated successfully',
  })
  async duplicateQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.service.duplicateQuotation(
      user.businessId,
      user.userId,
      id,
    );
    return { ok: true, data };
  }

  @Patch('quotations/:id/status')
  @ApiOperation({ summary: 'Transition quotation status' })
  @ApiParam({ name: 'id', description: 'Quotation ID' })
  @ApiBody({ type: UpdateQuotationStatusDto })
  @ApiResponse({
    status: 200,
    description: 'Quotation status updated successfully',
  })
  async updateQuotationStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateQuotationStatusSchema as unknown as ZodSchema<UpdateQuotationStatusInput>,
      ),
    )
    body: UpdateQuotationStatusInput,
  ) {
    const data = await this.service.updateQuotationStatus(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post('quotations/:id/convert')
  @ApiOperation({
    summary: 'Convert an ACCEPTED quotation into an authoritative sales invoice',
  })
  @ApiParam({ name: 'id', description: 'Quotation ID' })
  @ApiBody({ type: ConvertQuotationDto })
  @ApiResponse({
    status: 201,
    description: 'Quotation converted into sales invoice successfully',
  })
  @ApiResponse({
    status: 409,
    description: 'Quotation has already been converted',
  })
  async convertQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        ConvertQuotationSchema as unknown as ZodSchema<ConvertQuotationInput>,
      ),
    )
    body: ConvertQuotationInput,
  ) {
    const data = await this.service.convertQuotationToInvoice(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  // =========================================================================
  // PROFORMA INVOICES
  // =========================================================================

  @Post('proformas')
  @ApiOperation({
    summary:
      'Create a non-accounting proforma invoice (standalone or from a quotation)',
  })
  @ApiBody({ type: CreateProformaDto })
  @ApiResponse({
    status: 201,
    description: 'Proforma invoice created successfully',
  })
  async createProforma(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreateProformaSchema as unknown as ZodSchema<CreateProformaInput>,
      ),
    )
    body: CreateProformaInput,
  ) {
    const data = await this.service.createProforma(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('proformas')
  @ApiOperation({
    summary: 'List proforma invoices with search and filters',
  })
  @ApiResponse({ status: 200, description: 'Proforma invoices list returned' })
  async listProformas(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListProformasQuerySchema as unknown as ZodSchema<ListProformasQuery>,
      ),
    )
    query: ListProformasQuery,
  ) {
    const data = await this.service.listProformas(user.businessId, query);
    return { ok: true, data };
  }

  @Get('proformas/:id')
  @ApiOperation({ summary: 'Get full proforma invoice details' })
  @ApiParam({ name: 'id', description: 'Proforma Invoice ID' })
  @ApiResponse({
    status: 200,
    description: 'Proforma invoice details returned',
  })
  async getProforma(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.service.getProforma(user.businessId, id);
    return { ok: true, data };
  }

  @Patch('proformas/:id')
  @ApiOperation({ summary: 'Update a non-cancelled proforma invoice' })
  @ApiParam({ name: 'id', description: 'Proforma Invoice ID' })
  @ApiBody({ type: UpdateProformaDto })
  @ApiResponse({
    status: 200,
    description: 'Proforma invoice updated successfully',
  })
  async updateProforma(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateProformaSchema as unknown as ZodSchema<UpdateProformaInput>,
      ),
    )
    body: UpdateProformaInput,
  ) {
    const data = await this.service.updateProforma(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Patch('proformas/:id/status')
  @ApiOperation({ summary: 'Update proforma invoice status' })
  @ApiParam({ name: 'id', description: 'Proforma Invoice ID' })
  @ApiBody({ type: UpdateProformaStatusDto })
  @ApiResponse({
    status: 200,
    description: 'Proforma invoice status updated successfully',
  })
  async updateProformaStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateProformaStatusSchema as unknown as ZodSchema<UpdateProformaStatusInput>,
      ),
    )
    body: UpdateProformaStatusInput,
  ) {
    const data = await this.service.updateProformaStatus(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  // =========================================================================
  // DELIVERY CHALLANS
  // =========================================================================

  @Post('challans')
  @ApiOperation({
    summary:
      'Create a delivery challan (from accepted/converted quotation, invoice, or standalone)',
  })
  @ApiBody({ type: CreateChallanDto })
  @ApiResponse({
    status: 201,
    description: 'Delivery challan created successfully',
  })
  async createChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreateChallanSchema as unknown as ZodSchema<CreateChallanInput>,
      ),
    )
    body: CreateChallanInput,
  ) {
    const data = await this.service.createChallan(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('challans')
  @ApiOperation({
    summary: 'List delivery challans with search and filters',
  })
  @ApiResponse({ status: 200, description: 'Delivery challans list returned' })
  async listChallans(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListChallansQuerySchema as unknown as ZodSchema<ListChallansQuery>,
      ),
    )
    query: ListChallansQuery,
  ) {
    const data = await this.service.listChallans(user.businessId, query);
    return { ok: true, data };
  }

  @Get('challans/:id')
  @ApiOperation({ summary: 'Get full delivery challan details and dispatches' })
  @ApiParam({ name: 'id', description: 'Delivery Challan ID' })
  @ApiResponse({
    status: 200,
    description: 'Delivery challan details returned',
  })
  async getChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.service.getChallan(user.businessId, id);
    return { ok: true, data };
  }

  @Post('challans/:id/deliver')
  @ApiOperation({
    summary: 'Record partial or full delivery against a delivery challan',
  })
  @ApiParam({ name: 'id', description: 'Delivery Challan ID' })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate delivery dispatch',
  })
  @ApiBody({ type: RecordChallanDeliveryDto })
  @ApiResponse({
    status: 201,
    description: 'Delivery recorded successfully',
  })
  async recordChallanDelivery(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        RecordChallanDeliverySchema as unknown as ZodSchema<RecordChallanDeliveryInput>,
      ),
    )
    body: RecordChallanDeliveryInput,
  ) {
    const data = await this.service.recordChallanDelivery(
      user.businessId,
      user.userId,
      id,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Post('challans/:id/cancel')
  @ApiOperation({
    summary:
      'Cancel a delivery challan and reverse inventory if affectInventory was enabled',
  })
  @ApiParam({ name: 'id', description: 'Delivery Challan ID' })
  @ApiBody({ type: CancelChallanDto })
  @ApiResponse({
    status: 201,
    description: 'Delivery challan cancelled successfully',
  })
  @ApiResponse({
    status: 409,
    description: 'Delivery challan is already cancelled',
  })
  async cancelChallan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelChallanSchema as unknown as ZodSchema<CancelChallanInput>,
      ),
    )
    body: CancelChallanInput,
  ) {
    const data = await this.service.cancelChallan(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}
