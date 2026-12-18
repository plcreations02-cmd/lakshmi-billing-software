import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { GstRoleGuard } from './gst.role-guard';
import {
  FileGstFilingDto,
  FileGstFilingInput,
  FileGstFilingSchema,
  GstExportQuery,
  GstExportQuerySchema,
  GstReportQuery,
  GstReportQuerySchema,
  ListGstFilingsQuery,
  ListGstFilingsQuerySchema,
  ReopenGstFilingDto,
  ReopenGstFilingInput,
  ReopenGstFilingSchema,
  ReviewGstFilingDto,
  ReviewGstFilingInput,
  ReviewGstFilingSchema,
  UpdateGstSettingDto,
  UpdateGstSettingInput,
  UpdateGstSettingSchema,
} from './gst.schemas';
import { GstService } from './gst.service';

@ApiTags('GST Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/gst')
export class GstController {
  constructor(private readonly gstService: GstService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get GST configuration settings for the business' })
  @ApiResponse({ status: 200, description: 'GST settings returned' })
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.gstService.getSettings(user.businessId);
    return { ok: true, data };
  }

  @Patch('settings')
  @UseGuards(GstRoleGuard)
  @ApiOperation({ summary: 'Update GST configuration settings' })
  @ApiBody({ type: UpdateGstSettingDto })
  @ApiResponse({ status: 200, description: 'GST settings updated' })
  @ApiResponse({ status: 400, description: 'Invalid GSTIN or state code mismatch' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdateGstSettingSchema))
    body: UpdateGstSettingInput,
  ) {
    const data = await this.gstService.updateSettings(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('gstr1')
  @ApiOperation({ summary: 'Compute GSTR-1 outward supplies report' })
  @ApiResponse({ status: 200, description: 'GSTR-1 report returned' })
  async getGstr1(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(GstReportQuerySchema)) query: GstReportQuery,
  ) {
    const data = await this.gstService.getGstr1(user.businessId, query);
    return { ok: true, data };
  }

  @Get('gstr1/export')
  @ApiOperation({ summary: 'Export GSTR-1 report as XLSX or CSV' })
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  )
  @ApiResponse({ status: 200, description: 'GSTR-1 export file streamed' })
  async exportGstr1(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(GstExportQuerySchema)) query: GstExportQuery,
    @Res() res: Response,
  ) {
    const file = await this.gstService.exportGstr1(user.businessId, query);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    res.send(file.buffer);
  }

  @Get('gstr3b')
  @ApiOperation({ summary: 'Compute GSTR-3B summary return report' })
  @ApiResponse({ status: 200, description: 'GSTR-3B report returned' })
  async getGstr3b(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(GstReportQuerySchema)) query: GstReportQuery,
  ) {
    const data = await this.gstService.getGstr3b(user.businessId, query);
    return { ok: true, data };
  }

  @Get('gstr3b/export')
  @ApiOperation({ summary: 'Export GSTR-3B report as XLSX or CSV' })
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  )
  @ApiResponse({ status: 200, description: 'GSTR-3B export file streamed' })
  async exportGstr3b(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(GstExportQuerySchema)) query: GstExportQuery,
    @Res() res: Response,
  ) {
    const file = await this.gstService.exportGstr3b(user.businessId, query);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    res.send(file.buffer);
  }

  @Get('reconciliation')
  @ApiOperation({
    summary:
      'Reconcile GSTR-1, GSTR-3B, source documents, and M19 accounting ledger',
  })
  @ApiResponse({ status: 200, description: 'GST reconciliation returned' })
  async getReconciliation(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(GstReportQuerySchema)) query: GstReportQuery,
  ) {
    const data = await this.gstService.getReconciliation(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('filings')
  @ApiOperation({ summary: 'List GST filing records for the business' })
  @ApiResponse({ status: 200, description: 'GST filings returned' })
  async listFilings(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ListGstFilingsQuerySchema))
    query: ListGstFilingsQuery,
  ) {
    const data = await this.gstService.listFilings(user.businessId, query);
    return { ok: true, data };
  }

  @Post('filings/review')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GstRoleGuard)
  @ApiOperation({ summary: 'Mark a GST return period as REVIEWED' })
  @ApiBody({ type: ReviewGstFilingDto })
  @ApiResponse({ status: 200, description: 'GST filing marked as REVIEWED' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 409, description: 'Return already filed' })
  async reviewFiling(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(ReviewGstFilingSchema))
    body: ReviewGstFilingInput,
  ) {
    const data = await this.gstService.reviewFiling(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Post('filings/file')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GstRoleGuard)
  @ApiOperation({ summary: 'Mark a GST return period as FILED' })
  @ApiBody({ type: FileGstFilingDto })
  @ApiResponse({ status: 200, description: 'GST return marked as FILED' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 409, description: 'Duplicate filing without reopen' })
  async fileReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(FileGstFilingSchema))
    body: FileGstFilingInput,
  ) {
    const data = await this.gstService.fileReturn(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Post('filings/:id/reopen')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GstRoleGuard)
  @ApiOperation({ summary: 'Reopen a FILED or REVIEWED GST filing record' })
  @ApiParam({ name: 'id', description: 'GstFilingRecord ID' })
  @ApiBody({ type: ReopenGstFilingDto })
  @ApiResponse({ status: 200, description: 'GST filing reopened' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Filing record not found' })
  async reopenFiling(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ReopenGstFilingSchema))
    body: ReopenGstFilingInput,
  ) {
    const data = await this.gstService.reopenFiling(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}
