import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { z } from 'zod';
import { MessageHub } from './message-hub';
import { Database } from '../../common/db';
import { AuthRequest, parse, SessionGuard } from '../../common/http';
@Controller()
@UseGuards(SessionGuard)
export class MessagesController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(MessageHub) private hub: MessageHub,
  ) {}
  @Get('conversations') async list(@Req() req: AuthRequest) {
    return {
      data: await this.db.conversation.findMany({
        where: req.user.role === 'ADMIN' ? {} : { booking: { OR: [{ guestId: req.user.id }, { hostId: req.user.id }] } },
        include: {
          booking: {
            select: {
              property: { select: { id: true, title: true, images: true, city: true, country: true } },
              checkIn: true,
              checkOut: true,
              guests: true,
              total: true,
              currency: true,
              state: true,
              guest: { select: { id: true, name: true, profilePhotoUrl: true } },
              host: { select: { id: true, name: true, profilePhotoUrl: true } },
            },
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    };
  }
  private async member(id: string, userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { role: true } });
    const c = await this.db.conversation.findFirst({
      where: user?.role === 'ADMIN' ? { id } : { id, booking: { OR: [{ guestId: userId }, { hostId: userId }] } },
    });
    if (!c) throw new NotFoundException();
    return c;
  }
  @Get('conversations/:id/messages') async messages(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
  ) {
    const id = parse(z.uuid(), rawId);
    await this.member(id, req.user.id);
    const items = await this.db.message.findMany({
      where: { conversationId: id },
      include: { sender: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { data: items.reverse() };
  }
  @Post('conversations/:id/messages') async send(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId);
    await this.member(id, req.user.id);
    const input = parse(
      z.object({ body: z.string().trim().min(1).max(4000), clientMessageId: z.uuid() }).strict(),
      body,
    );
    const existing = await this.db.message.findUnique({
      where: {
        senderId_clientMessageId: { senderId: req.user.id, clientMessageId: input.clientMessageId },
      },
    });
    if (existing && (existing.conversationId !== id || existing.body !== input.body))
      throw new ConflictException('Message key has already been used.');
    const message = await this.db.message.upsert({
      where: {
        senderId_clientMessageId: {
          senderId: req.user.id,
          clientMessageId: input.clientMessageId,
        },
      },
      create: { ...input, conversationId: id, senderId: req.user.id },
      update: {},
      include: { sender: { select: { name: true } } },
    });
    await this.hub.publish(id);
    return { data: message };
  }
  @Post('bookings/:id/reviews') async review(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    const id = parse(z.uuid(), rawId),
      input = parse(
        z
          .object({
            rating: z.number().int().min(1).max(5),
            body: z.string().trim().min(10).max(2000),
          })
          .strict(),
        body,
      );
    const b = await this.db.booking.findFirst({
      where: {
        id,
        guestId: req.user.id,
        OR: [{ state: 'COMPLETED' }, { checkoutSubmittedAt: { not: null } }],
      },
    });
    if (!b) throw new ConflictException('Only a completed stay can be reviewed.');
    return {
      data: await this.db.review.create({
        data: { ...input, bookingId: id, propertyId: b.propertyId, authorId: req.user.id },
      }),
    };
  }
}
