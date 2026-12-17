import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, parse, requireRole } from '../../common/http';
import { publicUser } from '../../common/domain';
@Controller()
@UseGuards(SessionGuard)
export class UsersController {
  constructor(@Inject(Database) private db: Database) {}
  @Patch('users/me') async update(@Req() req: AuthRequest, @Body() body: unknown) {
    const v = parse(z.object({ name: z.string().trim().min(2).max(100) }).strict(), body);
    return { data: publicUser(await this.db.user.update({ where: { id: req.user.id }, data: v })) };
  }
  @Get('support/tickets') async tickets(@Req() req: AuthRequest) {
    return {
      data: await this.db.supportTicket.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    };
  }
  @Post('support/tickets') async create(@Req() req: AuthRequest, @Body() body: unknown) {
    const v = parse(
      z
        .object({
          subject: z.string().trim().min(5).max(150),
          body: z.string().trim().min(20).max(5000),
          bookingId: z.uuid().optional(),
        })
        .strict(),
      body,
    );
    if (
      v.bookingId &&
      !(await this.db.booking.findFirst({
        where: { id: v.bookingId, OR: [{ guestId: req.user.id }, { hostId: req.user.id }] },
      }))
    )
      throw new NotFoundException('Reservation not found.');
    return { data: await this.db.supportTicket.create({ data: { ...v, userId: req.user.id } }) };
  }
  @Get('admin/support/tickets') async all(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.supportTicket.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    };
  }
  @Patch('admin/support/tickets/:id') async respond(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'ADMIN');
    const id = parse(z.uuid(), rawId),
      v = parse(
        z.object({
          state: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
          response: z.string().trim().min(1).max(5000),
        }),
        body,
      );
    return {
      data: await this.db.$transaction(async (tx) => {
        const ticket = await tx.supportTicket.update({ where: { id }, data: v });
        await tx.auditLog.create({
          data: { actorId: req.user.id, action: 'SUPPORT_UPDATED', resourceId: id },
        });
        return ticket;
      }),
    };
  }
}
