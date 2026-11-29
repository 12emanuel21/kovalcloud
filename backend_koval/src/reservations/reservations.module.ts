import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import { MetaWhatsAppModule } from '../meta-whatsapp/meta-whatsapp.module';
import { ReservationsController, TablesController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [AuthModule, OrdersModule, forwardRef(() => MetaWhatsAppModule)],
  controllers: [TablesController, ReservationsController],
  providers: [ReservationsService],
})
export class ReservationsModule {}
