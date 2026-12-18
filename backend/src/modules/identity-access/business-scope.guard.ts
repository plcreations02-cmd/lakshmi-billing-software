import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthenticatedUser } from './current-user.decorator';

@Injectable()
export class BusinessScopeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
      params?: Record<string, string | undefined>;
      headers?: Record<string, string | string[] | undefined>;
      query?: Record<string, unknown>;
      body?: Record<string, unknown>;
    }>();

    const userBusinessId = request.user?.businessId;
    if (!userBusinessId) {
      throw new ForbiddenException('Access denied for target business');
    }

    const headerBusinessId = request.headers?.['x-business-id'];
    const normalizedHeaderBusinessId = Array.isArray(headerBusinessId)
      ? headerBusinessId[0]
      : headerBusinessId;

    const candidates = [
      request.params?.businessId,
      normalizedHeaderBusinessId,
      typeof request.query?.businessId === 'string'
        ? request.query.businessId
        : undefined,
      typeof request.body?.businessId === 'string'
        ? request.body.businessId
        : undefined,
    ].filter((value): value is string => Boolean(value));

    for (const targetBusinessId of candidates) {
      if (targetBusinessId !== userBusinessId) {
        throw new ForbiddenException('Access denied for target business');
      }
    }

    return true;
  }
}
