import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';

import { AgentRuntimeClient } from '../runtime/agent-runtime.client';

/** Proxies runtime capabilities so the dashboard only ever talks to the control plane. */
@Controller('system')
export class SystemController {
  constructor(private readonly runtime: AgentRuntimeClient) {}

  @Get('integrations')
  async integrations() {
    try {
      const [integrations, catalog] = await Promise.all([this.runtime.integrations(), this.runtime.catalog()]);
      return { runtime: 'reachable', ...integrations, catalog };
    } catch (err) {
      throw new ServiceUnavailableException(`agent runtime unreachable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
