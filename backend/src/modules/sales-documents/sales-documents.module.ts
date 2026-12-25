import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { SalesInvoicingModule } from '../sales-invoicing/sales-invoicing.module';
import { SalesDocumentsController } from './sales-documents.controller';
import { SalesDocumentsService } from './sales-documents.service';

@Module({
  imports: [PrismaModule, SalesInvoicingModule],
  controllers: [SalesDocumentsController],
  providers: [SalesDocumentsService],
  exports: [SalesDocumentsService],
})
export class SalesDocumentsModule {}
