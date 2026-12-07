import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';

/**
 * Optional shared-secret auth for self-hosted installs.
 *
 * SENTINEL_API_TOKEN unset  -> open API (local development only).
 * SENTINEL_API_TOKEN set    -> every request needs `Authorization: Bearer <token>`,
 *                              except health probes. Alertmanager supports this
 *                              natively via `http_config.authorization`.
 * This is deliberately simple; SSO / per-user identity is a later layer.
 */
@Injectable()
export class ApiTokenGuard implements CanActivate {
  private readonly token: Buffer | null;

  constructor(config: ConfigService) {
    const t = config.get<string>('SENTINEL_API_TOKEN');
    this.token = t ? Buffer.from(t) : null;
  }

  canActivate(ctx: ExecutionContext): boolean {
    if (!this.token) return true;
    const req = ctx.switchToHttp().getRequest<{ path: string; method: string; headers: Record<string, string | undefined> }>();
    if (req.method === 'OPTIONS' || req.path.startsWith('/api/v1/health')) return true;

    const header = req.headers['authorization'] ?? '';
    const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    // Constant-time comparison: don't leak how many characters matched.
    if (given.length !== this.token.length || !timingSafeEqual(given, this.token)) {
      throw new UnauthorizedException('Missing or invalid API token');
    }
    return true;
  }
}
