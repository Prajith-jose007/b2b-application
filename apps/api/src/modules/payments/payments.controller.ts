import {
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
  Headers,
  RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { PaymentsService } from './payments.service';
import { AuthRequest, parse, SessionGuard } from '../../common/http';
@Controller()
export class PaymentsController {
  constructor(@Inject(PaymentsService) private payments: PaymentsService) {}
  @Get('payments/config') config() {
    return {
      data: {
        enabled: !!process.env.PAYMENT_SECRET_KEY && !!process.env.PAYMENT_PUBLISHABLE_KEY,
        publishableKey: process.env.PAYMENT_PUBLISHABLE_KEY || null,
      },
    };
  }
  @Post('bookings/:id/payment-intent') @UseGuards(SessionGuard) async intent(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return { data: await this.payments.intent(req.user, parse(z.uuid(), id)) };
  }
  @Post('webhooks/payments/stripe') async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    return this.payments.webhook(req.rawBody!, signature);
  }
}
