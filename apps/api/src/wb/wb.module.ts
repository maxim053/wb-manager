import { Module } from '@nestjs/common';
import { WbContentClient } from './content.client';
import { WbPromotionClient } from './promotion.client';
@Module({
  providers: [
    { provide: WbContentClient, useFactory: () => new WbContentClient() },
    { provide: WbPromotionClient, useFactory: () => new WbPromotionClient() },
  ],
  exports: [WbContentClient, WbPromotionClient],
})
export class WbModule {}
