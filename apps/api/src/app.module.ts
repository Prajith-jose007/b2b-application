import { MfaController } from './modules/auth/mfa.controller';
import { AgenciesController } from './modules/control/agencies.controller';
import { DocumentsController } from './modules/control/documents.controller';
import { IntegrationsController } from './modules/control/integrations.controller';
import { ControlController, PublicContentController } from './modules/control/control.controller';
import { InspectionsController } from './modules/control/inspections.controller';
import { CleaningWhatsAppController } from './modules/control/cleaning-whatsapp.controller';
import { PartnerController } from './modules/control/partner.controller';
import { ItinerariesController } from './modules/itineraries/itineraries.controller';
import { AdminOperationsController } from './modules/admin/operations.controller';
import { AirbnbCalendarController } from './modules/admin/airbnb-calendar.controller';
import { AirbnbCalendarService } from './modules/admin/airbnb-calendar.service';
import { BookingEmailController } from './modules/admin/booking-email.controller';
import { BookingEmailService } from './modules/admin/booking-email.service';
import { Controller, Get, Inject, Module } from '@nestjs/common';
import { UsersController } from './modules/users/users.controller';
import { PasswordResetController } from './modules/auth/password-reset.controller';
import { PayoutsService } from './modules/payouts/payouts.service';
import { PayoutsController } from './modules/payouts/payouts.controller';
import { MediaController } from './modules/properties/media.controller';
import { UploadsController } from './modules/properties/uploads.controller';
import { MessageHub } from './modules/messages/message-hub';
import { Database } from './common/db';
import { OptionalSessionGuard, SessionGuard } from './common/http';
import { Worker } from './common/worker';
import { AuthController } from './modules/auth/auth.controller';
import { PropertiesController } from './modules/properties/properties.controller';
import { BookingsController } from './modules/bookings/bookings.controller';
import { BookingsService } from './modules/bookings/bookings.service';
import { PaymentsController } from './modules/payments/payments.controller';
import { PaymentsService } from './modules/payments/payments.service';
import { MessagesController } from './modules/messages/messages.controller';
import { AdminController } from './modules/admin/admin.controller';
@Controller('health')
class HealthController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('live') live() {
    return { data: { status: 'ok' } };
  }
  @Get('ready') async ready() {
    await this.db.$queryRaw`SELECT 1`;
    return { data: { status: 'ok' } };
  }
}
@Module({
  controllers: [
    MfaController,
    AgenciesController,
    DocumentsController,
    IntegrationsController,
    ControlController,
    InspectionsController,
    CleaningWhatsAppController,
    PublicContentController,
    PartnerController,
    AdminOperationsController,
    AirbnbCalendarController,
    BookingEmailController,
    ItinerariesController,
    MediaController,
    UploadsController,
    PayoutsController,
    UsersController,
    PasswordResetController,
    HealthController,
    AuthController,
    PropertiesController,
    BookingsController,
    PaymentsController,
    MessagesController,
    AdminController,
  ],
  providers: [
    MessageHub,
    PayoutsService,
    Database,
    SessionGuard,
    OptionalSessionGuard,
    BookingsService,
    PaymentsService,
    Worker,
    AirbnbCalendarService,
    BookingEmailService,
  ],
})
export class AppModule {}
