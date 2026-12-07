import { Global, Module } from '@nestjs/common';

import { AgentRuntimeClient } from './agent-runtime.client';

@Global()
@Module({
  providers: [AgentRuntimeClient],
  exports: [AgentRuntimeClient],
})
export class RuntimeModule {}
