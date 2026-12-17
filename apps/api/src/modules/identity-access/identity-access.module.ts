import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BusinessScopeGuard } from './business-scope.guard';
import { JwtAuthGuard } from './jwt-auth.guard';

@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, BusinessScopeGuard],
  exports: [AuthService, JwtAuthGuard, BusinessScopeGuard],
})
export class IdentityAccessModule {}
