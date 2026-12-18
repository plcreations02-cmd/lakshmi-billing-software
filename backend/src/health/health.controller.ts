import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  ok: boolean;
  service: string;
  timestamp: string;
}

@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      ok: true,
      service: 'pl-creations-api',
      timestamp: new Date().toISOString(),
    };
  }
}
