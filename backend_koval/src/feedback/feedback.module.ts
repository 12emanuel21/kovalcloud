import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FeedbackController, PublicFeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({
  imports: [AuthModule],
  controllers: [PublicFeedbackController, FeedbackController],
  providers: [FeedbackService],
})
export class FeedbackModule {}
