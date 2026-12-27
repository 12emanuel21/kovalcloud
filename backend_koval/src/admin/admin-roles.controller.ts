import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { SUDO_HEADER } from '../auth/sudo';
import { AdminRolesService } from './admin-roles.service';
import { CreateRoleProfileDto, UpdateRoleProfileDto } from './dto/role-profile.dto';

const pipe = () => new ValidationPipe({ whitelist: true, transform: true });

/** Perfiles de rol y su catálogo de permisos: exclusivo del SUPERADMIN */
@Controller('admin/roles')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPERADMIN)
export class AdminRolesController {
  constructor(private readonly roles: AdminRolesService) {}

  @Get()
  list() {
    return this.roles.list();
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body(pipe()) dto: CreateRoleProfileDto, @Headers(SUDO_HEADER) sudoToken?: string) {
    return this.roles.create(dto, { user, sudoToken });
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(pipe()) dto: UpdateRoleProfileDto,
    @Headers(SUDO_HEADER) sudoToken?: string,
  ) {
    return this.roles.update(id, dto, { user, sudoToken });
  }

  @Delete(':id')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Headers(SUDO_HEADER) sudoToken?: string) {
    return this.roles.remove(id, { user, sudoToken });
  }
}
