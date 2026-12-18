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
  AdjustStockDto,
  AdjustStockInput,
  AdjustStockSchema,
  CreateProductDto,
  CreateProductInput,
  CreateProductSchema,
  ListProductsQuery,
  ListProductsQuerySchema,
  ListWarehousesQuery,
  ListWarehousesQuerySchema,
  UpdateProductDto,
  UpdateProductInput,
  UpdateProductSchema,
} from './inventory.schemas';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('warehouses')
  @ApiOperation({ summary: 'List active warehouses for the business' })
  @ApiResponse({ status: 200, description: 'Warehouses list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business or branch' })
  async listWarehouses(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListWarehousesQuerySchema as unknown as ZodSchema<ListWarehousesQuery>,
      ),
    )
    query: ListWarehousesQuery,
  ) {
    const data = await this.inventoryService.listWarehouses(
      user.businessId,
      query.branchId,
    );
    return { ok: true, data };
  }

  @Get('alerts')
  @ApiOperation({ summary: 'Get low-stock and expiring-soon inventory alerts' })
  @ApiResponse({ status: 200, description: 'Inventory alerts returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getInventoryAlerts(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.inventoryService.getInventoryAlerts(user.businessId);
    return { ok: true, data };
  }

  @Get('products')
  @ApiOperation({ summary: 'List products with filtering, search, and pagination' })
  @ApiResponse({ status: 200, description: 'Products list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target business, branch, or warehouse' })
  async listProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListProductsQuerySchema as unknown as ZodSchema<ListProductsQuery>,
      ),
    )
    query: ListProductsQuery,
  ) {
    const data = await this.inventoryService.listProducts(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('products/:id')
  @ApiOperation({ summary: 'Get product details with warehouse balances and audit history' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async getProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.inventoryService.getProduct(user.businessId, id);
    return { ok: true, data };
  }

  @Post('products')
  @ApiOperation({ summary: 'Create a new product and initial inventory balance' })
  @ApiBody({ type: CreateProductDto })
  @ApiResponse({ status: 201, description: 'Product created successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target warehouse' })
  @ApiResponse({ status: 409, description: 'Duplicate SKU in business' })
  async createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreateProductSchema as unknown as ZodSchema<CreateProductInput>,
      ),
    )
    body: CreateProductInput,
  ) {
    const data = await this.inventoryService.createProduct(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Patch('products/:id')
  @ApiOperation({ summary: 'Update an existing product' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiBody({ type: UpdateProductDto })
  @ApiResponse({ status: 200, description: 'Product updated successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  @ApiResponse({ status: 409, description: 'Duplicate SKU in business' })
  async updateProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateProductSchema as unknown as ZodSchema<UpdateProductInput>,
      ),
    )
    body: UpdateProductInput,
  ) {
    const data = await this.inventoryService.updateProduct(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Delete('products/:id')
  @ApiOperation({ summary: 'Delete a product without invoice or bill line items' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  @ApiResponse({ status: 409, description: 'Product has existing sales invoice or purchase bill items' })
  async deleteProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.inventoryService.deleteProduct(
      user.businessId,
      user.userId,
      id,
    );
    return { ok: true, data };
  }

  @Post('products/:id/adjust-stock')
  @ApiOperation({ summary: 'Adjust product stock quantity for a warehouse and batch' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiBody({ type: AdjustStockDto })
  @ApiResponse({ status: 201, description: 'Stock adjusted successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed or resulting stock is negative' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Access denied for target warehouse' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async adjustStock(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        AdjustStockSchema as unknown as ZodSchema<AdjustStockInput>,
      ),
    )
    body: AdjustStockInput,
  ) {
    const data = await this.inventoryService.adjustStock(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}
