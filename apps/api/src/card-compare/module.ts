import {
  Module,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  Inject,
  ParseUUIDPipe,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthRequest, RequirePermission } from '../security';
import { CardCompareService } from './service';
import { MAX_FILE } from './parser';
@Controller('card-compare/cases')
@RequirePermission('card_compare', 'view')
class CardCompareController {
  constructor(
    @Inject(CardCompareService) private service: CardCompareService,
  ) {}
  @Get() list(@Query() q: unknown) {
    return this.service.list(q);
  }
  @Post() @RequirePermission('card_compare', 'edit') create(
    @Body() b: unknown,
    @Req() r: AuthRequest,
  ) {
    return this.service.create(b, r.user.id);
  }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }
  @Patch(':id') @RequirePermission('card_compare', 'edit') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: unknown,
  ) {
    return this.service.update(id, b);
  }
  @Get(':id/report') async report(@Param('id', ParseUUIDPipe) id: string) {
    return (await this.service.detail(id)).calculation;
  }
  @Post(':id/selection') @RequirePermission('card_compare', 'edit') selection(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.selection(id);
  }
  @Post(':id/files')
  @RequirePermission('card_compare', 'edit')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: unknown,
    @Req() r: AuthRequest,
  ) {
    return this.service.upload(id, file, r.user.id);
  }
  @Post(':id/files/:fid/confirm')
  @RequirePermission('card_compare', 'edit')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fid', ParseUUIDPipe) fid: string,
    @Body() b: unknown,
  ) {
    return this.service.confirm(id, fid, b);
  }
  @Delete(':id/files/:fid')
  @RequirePermission('card_compare', 'edit')
  removeFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fid', ParseUUIDPipe) fid: string,
  ) {
    return this.service.deleteFile(id, fid);
  }
  @Post(':id/competitors')
  @RequirePermission('card_compare', 'edit')
  addCompetitor(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    return this.service.addCompetitor(id, b);
  }
  @Patch(':id/competitors/:cid')
  @RequirePermission('card_compare', 'edit')
  exclude(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('cid', ParseUUIDPipe) cid: string,
    @Body() b: unknown,
  ) {
    return this.service.exclude(id, cid, b);
  }
  @Delete(':id/competitors/:cid')
  @RequirePermission('card_compare', 'edit')
  removeCompetitor(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('cid', ParseUUIDPipe) cid: string,
    @Body() b: unknown,
  ) {
    return this.service.exclude(id, cid, b, true);
  }
}
@Module({
  controllers: [CardCompareController],
  providers: [CardCompareService],
  exports: [CardCompareService],
})
export class CardCompareModule {}
