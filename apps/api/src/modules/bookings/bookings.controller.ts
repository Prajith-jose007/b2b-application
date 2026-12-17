import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { BookingsService } from './bookings.service';
import { AuthRequest, OptionalAuthRequest, parse, OptionalSessionGuard, SessionGuard, requireRole, hash } from '../../common/http';
import { Database } from '../../common/db';
import { localDate } from '../../common/domain';
@Controller()
export class BookingsController {
  constructor(
    @Inject(BookingsService) private bookings: BookingsService,
    @Inject(Database) private db: Database,
  ) {}
  @Post('quotes') @UseGuards(OptionalSessionGuard) async quote(@Req() req: OptionalAuthRequest, @Body() body: unknown) {
    return { data: await this.bookings.quote(req.user, body) };
  }
  @Post('booking-holds') @UseGuards(OptionalSessionGuard) async hold(
    @Req() req: OptionalAuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string,
    @Headers('x-client-platform') platform: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { quoteId } = parse(z.object({ quoteId: z.uuid() }).strict(), body);
    parse(z.string().min(16).max(128), key);
    const booking = await this.bookings.hold(req.user, quoteId, key);
    let guestSessionToken: string | undefined;
    if (!req.user) {
      const token = randomBytes(32).toString('base64url');
      guestSessionToken = token;
      const expiresAt = new Date(Date.now() + 7 * 86400000);
      await this.db.session.create({
        data: { userId: booking.guestId, tokenHash: hash(token), expiresAt },
      });
      res.cookie('roam_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        expires: expiresAt,
      });
    }
    return {
      data:
        platform === 'mobile' && guestSessionToken
          ? { ...booking, guestSessionToken }
          : booking,
    };
  }
  @Get('bookings') @UseGuards(SessionGuard) async list(@Req() req: AuthRequest) {
    return { data: await this.bookings.list(req.user) };
  }
  @Get('host/bookings') @UseGuards(SessionGuard) async host(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    return { data: await this.bookings.list(req.user, true) };
  }
  @Get('host/today') @UseGuards(SessionGuard) async hostToday(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    const now = new Date();
    const rangeStart = new Date(now.getTime() - 2 * 86400000);
    const rangeEnd = new Date(now.getTime() + 2 * 86400000);
    const bookings = await this.db.booking.findMany({
      where: {
        hostId: req.user.id,
        state: 'CONFIRMED',
        OR: [
          { checkIn: { gte: rangeStart, lte: rangeEnd } },
          { checkOut: { gte: rangeStart, lte: rangeEnd } },
        ],
      },
      select: {
        id: true,
        contactName: true,
        guests: true,
        checkIn: true,
        checkOut: true,
        checkedInAt: true,
        checkoutSubmittedAt: true,
        guest: { select: { name: true } },
        property: { select: { id: true, title: true, images: true, timezone: true } },
      },
      take: 500,
    });
    const events = bookings.flatMap((booking) => {
      const today = localDate(booking.property.timezone, now);
      const guestName = booking.contactName || booking.guest.name || 'Guest';
      const timezone = booking.property.timezone === 'Africa/Nairobi' ? 'EAT'
        : new Intl.DateTimeFormat('en-US', { timeZone: booking.property.timezone, timeZoneName: 'short' })
            .formatToParts(now).find((part) => part.type === 'timeZoneName')?.value || booking.property.timezone;
      const shared = {
        bookingId: booking.id,
        guestName,
        guestCount: booking.guests,
        property: { id: booking.property.id, title: booking.property.title, image: booking.property.images[0] || null },
        timezone,
      };
      const dayEvents = [];
      if (!booking.checkedInAt && booking.checkIn.toISOString().slice(0, 10) === today) {
        dayEvents.push({
          ...shared,
          id: `${booking.id}:CHECK_IN`,
          type: 'CHECK_IN' as const,
          time: '14:00',
          title: booking.guests > 1 ? `${guestName}’s group of ${booking.guests} checks in` : `${guestName} checks in`,
        });
      }
      if (!booking.checkoutSubmittedAt && booking.checkOut.toISOString().slice(0, 10) === today) {
        dayEvents.push({
          ...shared,
          id: `${booking.id}:CHECK_OUT`,
          type: 'CHECK_OUT' as const,
          time: '10:00',
          title: booking.guests > 1 ? `${guestName}’s group of ${booking.guests} checks out` : `${guestName} checks out`,
        });
      }
      return dayEvents;
    }).sort((a, b) => a.time.localeCompare(b.time));
    return { data: events };
  }
  @Get('bookings/:id') @UseGuards(SessionGuard) async detail(@Req() req: AuthRequest, @Param('id') id: string) {
    return { data: await this.bookings.detail(req.user, parse(z.uuid(), id)) };
  }
  @Post('bookings/:id/cancel') @UseGuards(SessionGuard) async cancel(@Req() req: AuthRequest, @Param('id') id: string) {
    return { data: await this.bookings.cancel(req.user, parse(z.uuid(), id)) };
  }
  @Post('bookings/:id/checkout') @UseGuards(SessionGuard) async checkout(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { damageDescription } = parse(
      z.object({ damageDescription: z.string().trim().max(2000).optional() }).strict(),
      body,
    );
    return { data: await this.bookings.submitCheckout(req.user, parse(z.uuid(), id), damageDescription) };
  }
  @Post('admin/bookings/:id/check-in') @UseGuards(SessionGuard) async adminCheckIn(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.bookings.adminCheckIn(req.user.id, parse(z.uuid(), id)),
    };
  }
  @Post('host/bookings/:id/approve') @UseGuards(SessionGuard) async approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    requireRole(req, 'HOST');
    return { data: await this.bookings.approve(req.user, parse(z.uuid(), id), true) };
  }
  @Post('host/bookings/:id/decline') @UseGuards(SessionGuard) async decline(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    requireRole(req, 'HOST');
    return { data: await this.bookings.approve(req.user, parse(z.uuid(), id), false) };
  }
  @Post('admin/bookings/:id/approve') @UseGuards(SessionGuard) async adminApprove(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    requireRole(req, 'ADMIN');
    return { data: await this.bookings.approve(req.user, parse(z.uuid(), id), true) };
  }
  @Post('admin/bookings/:id/decline') @UseGuards(SessionGuard) async adminDecline(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    requireRole(req, 'ADMIN');
    return { data: await this.bookings.approve(req.user, parse(z.uuid(), id), false) };
  }
}
