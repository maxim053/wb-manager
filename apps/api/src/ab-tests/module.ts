import { AbEngine } from './engine';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { WbModule } from '../wb/wb.module';
import { AbController } from './controller';
import { AbService } from './service';
@Module({
  imports: [WbModule, ScheduleModule.forRoot()],
  providers: [AbService, AbEngine],
  controllers: [AbController],
  exports: [AbService],
})
export class AbModule {}
