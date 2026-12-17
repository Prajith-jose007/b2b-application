import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthRequest, parse, requireRole, SessionGuard } from '../../common/http';
import { BookingEmailService } from './booking-email.service';

@Controller('admin/booking-email')
export class BookingEmailController {
  constructor(@Inject(BookingEmailService) private readonly email: BookingEmailService) {}

  @Get('status') @UseGuards(SessionGuard) async status(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.email.status() };
  }

  @Get('imports') @UseGuards(SessionGuard) async imports(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.email.imports() };
  }

  @Get('connect') @UseGuards(SessionGuard) async connect(@Req() req: AuthRequest, @Res() response: Response) {
    requireRole(req, 'ADMIN');
    response.redirect(await this.email.authorizationUrl(req.user.id));
  }

  @Get('oauth/callback') @UseGuards(SessionGuard) async callback(@Req() req: AuthRequest, @Query() query: Record<string, string>, @Res() response: Response) {
    requireRole(req, 'ADMIN');
    const input = parse(z.object({ code: z.string().min(1).max(4096), state: z.string().min(1).max(4096) }).strict(), query);
    await this.email.completeOAuth(input.code, input.state, req.user.id);
    const base = process.env.WEB_PUBLIC_URL || 'http://localhost:3000';
    response.redirect(`${base.replace(/\/$/, '')}/admin?bookingEmail=connected`);
  }

  @Post('sync') @UseGuards(SessionGuard) async sync(@Req() req: AuthRequest, @Body() body: unknown) {
    requireRole(req, 'ADMIN');
    const input = parse(z.object({ days: z.number().int().min(1).max(3650).default(30) }).strict(), body);
    return { data: await this.email.sync(input.days) };
  }

  @Post('disconnect') @UseGuards(SessionGuard) async disconnect(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return { data: await this.email.disconnect() };
  }

  @Post('imports/:id/review') @UseGuards(SessionGuard) async review(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const input = parse(z.object({ action: z.enum(['IMPORT', 'IGNORE']), propertyId: z.uuid().nullable().optional() }).strict(), body);
    return { data: await this.email.reviewImport(parse(z.uuid(), id), input.propertyId ?? null, input.action) };
  }
}
