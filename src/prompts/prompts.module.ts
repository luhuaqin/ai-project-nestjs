import { Module } from '@nestjs/common';
import { PromptsService } from './prompts.service.js';
import { PromptsController } from './prompts.controller.js';

@Module({
  providers: [PromptsService],
  controllers: [PromptsController]
})
export class PromptsModule {}
