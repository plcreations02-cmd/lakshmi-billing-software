import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthenticatedUser } from './current-user.decorator';
import { verifyAccessToken } from './jwt.util';

export const DEFAULT_JWT_ACCESS_SECRET =
  'dev-only-lakshmi-access-secret-min-32-chars';

export function getJwtAccessSecret(): string {
  return process.env.JWT_ACCESS_SECRET || DEFAULT_JWT_ACCESS_SECRET;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
      user?: AuthenticatedUser;
    }>();

    const rawAuthHeader = request.headers?.authorization;
    const authHeader = Array.isArray(rawAuthHeader)
      ? rawAuthHeader[0]
      : rawAuthHeader;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid authorization token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedException('Missing or invalid authorization token');
    }

    try {
      const payload = verifyAccessToken(token, getJwtAccessSecret());
      request.user = {
        userId: payload.userId,
        email: payload.email,
        businessId: payload.businessId,
        roleId: payload.roleId,
        roleName: payload.roleName,
      };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
