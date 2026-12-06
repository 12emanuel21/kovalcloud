import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LeadsService } from './leads.service';
import { PublicLeadsController, SuperadminLeadsController } from './leads.controller';

@Module({
  imports: [AuthModule],
  controllers: [PublicLeadsController, SuperadminLeadsController],
  providers: [LeadsService],
  exports: [LeadsService],
})
export class LeadsModule {}
