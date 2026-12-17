import { Controller, Get, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { Database } from '../../common/db';
import { AuthRequest, SessionGuard, requireRole } from '../../common/http';
import { PayoutsService } from './payouts.service';
@Controller()
@UseGuards(SessionGuard)
export class PayoutsController {
  constructor(
    @Inject(PayoutsService) private payouts: PayoutsService,
    @Inject(Database) private db: Database,
  ) {}
  @Post('host/payout-onboarding') async onboard(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    return { data: await this.payouts.onboard(req.user) };
  }
  @Get('host/earnings') async earnings(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    return { data: await this.payouts.earnings(req.user) };
  }
  @Get('host/payouts') async list(@Req() req: AuthRequest) {
    requireRole(req, 'HOST');
    return { data: (await this.payouts.earnings(req.user)).payouts };
  }
  @Get('admin/payouts') async admin(@Req() req: AuthRequest) {
    requireRole(req, 'ADMIN');
    return {
      data: await this.db.payout.findMany({
        orderBy: { createdAt: 'desc' },
        include: { booking: { select: { payoutPaused: true, payoutPauseReason: true } } },
        take: 100,
      }),
    };
  }
}
