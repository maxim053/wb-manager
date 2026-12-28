import {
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
  StreamableFile,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermission, AuthRequest } from '../security';
import { AbService } from './service';
@Controller('ab-tests')
@RequirePermission('ab_tests', 'view')
export class AbController {
  constructor(@Inject(AbService) private service: AbService) {}
  @Get('catalog') catalog(@Query() q: unknown) {
    return this.service.catalog(q);
  }
  @Get() list(@Query() q: unknown) {
    return this.service.list(q);
  }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }
  @Get(':id/report') report(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.report(id);
  }
  @Post() @RequirePermission('ab_tests', 'edit') create(
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    return this.service.create(body, req.user.id);
  }
  @Patch(':id') @RequirePermission('ab_tests', 'edit') patch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.patch(id, body);
  }
  @Post(':id/variants')
  @RequirePermission('ab_tests', 'edit')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 },
    }),
  )
  addVariant(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    return this.service.variant(id, body, file);
  }
  @Patch(':id/variants/:vid')
  @RequirePermission('ab_tests', 'edit')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 },
    }),
  )
  variant(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
    @Body() body: any,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    return this.service.variant(id, body, file, vid);
  }
  @Delete(':id/variants/:vid') @RequirePermission('ab_tests', 'edit') remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
  ) {
    return this.service.deleteVariant(id, vid);
  }
  @Get(':id/variants/:vid/image')
  @Header('Cache-Control', 'private, no-store')
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vid', ParseUUIDPipe) vid: string,
  ) {
    return new StreamableFile(await this.service.image(id, vid), {
      type: 'image/webp',
    });
  }
  @Post(':id/restore') @RequirePermission('ab_tests', 'edit') restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.transition(id, 'restore', body);
  }
  @Post(':id/start') @RequirePermission('ab_tests', 'edit') start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.transition(id, 'start', body);
  }
  @Post(':id/pause') @RequirePermission('ab_tests', 'edit') pause(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.transition(id, 'pause');
  }
  @Post(':id/resume') @RequirePermission('ab_tests', 'edit') resume(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.transition(id, 'resume', body);
  }
  @Post(':id/complete') @RequirePermission('ab_tests', 'edit') complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.transition(id, 'complete', body);
  }
  @Post(':id/tick') @RequirePermission('ab_tests', 'edit') tick(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.tick(id);
  }
}
