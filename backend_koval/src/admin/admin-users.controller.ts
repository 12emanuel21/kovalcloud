import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards, ValidationPipe } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { SUDO_HEADER } from '../auth/sudo';
import { AdminUsersService } from './admin-users.service';
import { ListAdminUsersQuery } from './dto/list-admin-users.query';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { ResetUserPasswordDto } from './dto/reset-user-password.dto';

const pipe = () => new ValidationPipe({ whitelist: true, transform: true });

/** Gestión global de usuarios: exclusivo del SUPERADMIN */
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPERADMIN)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  list(@Query(pipe()) query: ListAdminUsersQuery) {
    return this.users.list(query);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body(pipe()) dto: CreateAdminUserDto, @Headers(SUDO_HEADER) sudoToken?: string) {
    return this.users.create(dto, { user, sudoToken });
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe()) dto: UpdateAdminUserDto,
    @Headers(SUDO_HEADER) sudoToken?: string,
  ) {
    return this.users.update(user.id, id, dto, { user, sudoToken });
  }

  @Post(':id/reset-password')
  resetPassword(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe()) dto: ResetUserPasswordDto,
    @Headers(SUDO_HEADER) sudoToken?: string,
  ) {
    return this.users.resetPassword(user.id, id, dto.password, { user, sudoToken });
  }
}
