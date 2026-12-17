import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthRequest, parse, requireRole, SessionGuard } from '../../common/http';
import { AirbnbCalendarService } from './airbnb-calendar.service';

@Controller()
export class AirbnbCalendarController {
  constructor(@Inject(AirbnbCalendarService) private calendars: AirbnbCalendarService) {}

  @Get('calendar/airbnb/:token.ics') async feed(
    @Param('token') token: string,
    @Res() response: Response,
  ) {
    const calendar = await this.calendars.export(token);
    response.set({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'inline; filename="roam-calendar.ics"',
    });
    response.send(calendar);
  }

  @Get('admin/properties/:id/airbnb-calendar')
  @UseGuards(SessionGuard)
  async settings(@Req() req: AuthRequest, @Param('id') id: string) {
    requireRole(req, 'ADMIN');
    return { data: await this.calendars.settings(parse(z.uuid(), id)) };
  }

  @Put('admin/properties/:id/airbnb-calendar')
  @UseGuards(SessionGuard)
  async configure(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const input = parse(z.object({
      importUrl: z.string().max(10000).nullable().optional(),
      listingUrl: z.string().max(10000).nullable().optional(),
      autoSyncEnabled: z.boolean().optional(),
    }).strict(), body);
    return { data: await this.calendars.configure(parse(z.uuid(), id), input.importUrl, input.listingUrl, input.autoSyncEnabled) };
  }

  @Post('admin/properties/:id/airbnb-calendar/sync')
  @UseGuards(SessionGuard)
  async sync(@Req() req: AuthRequest, @Param('id') id: string) {
    requireRole(req, 'ADMIN');
    return { data: await this.calendars.syncProperty(parse(z.uuid(), id)) };
  }

  @Put('admin/properties/:id/airbnb-calendar/auto-sync')
  @UseGuards(SessionGuard)
  async autoSync(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const input = parse(z.object({ enabled: z.boolean() }).strict(), body);
    return { data: await this.calendars.setAutoSync(parse(z.uuid(), id), input.enabled) };
  }

  @Post('admin/airbnb-calendars/sync-all')
  @UseGuards(SessionGuard)
  async syncAll(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    const listings = await this.calendars.syncAllConfigured();
    return {
      data: {
        listings,
        synced: listings.filter((listing) => !('error' in listing)).length,
        failed: listings.filter((listing) => 'error' in listing).length,
      },
    };
  }
}
