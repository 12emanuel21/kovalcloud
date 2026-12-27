import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAdminUserDto } from './create-admin-user.dto';

const UUID = '11111111-1111-4111-8111-111111111111';
const base = { name: 'Ana', email: 'a@x.co', password: 'Passw0rd!', role: 'OWNER', restaurantId: UUID };

async function check(over: Record<string, unknown>, omit: string[] = []) {
  const plain: Record<string, unknown> = { ...base, ...over };
  for (const k of omit) delete plain[k];
  const dto = plainToInstance(CreateAdminUserDto, plain);
  const errors = await validate(dto);
  return { dto, errors, props: errors.map((e) => e.property), msgs: errors.flatMap((e) => Object.values(e.constraints ?? {})) };
}

describe('CreateAdminUserDto', () => {
  it('payload válido pasa (OWNER y KITCHEN con sede)', async () => {
    expect((await check({})).errors).toHaveLength(0);
    expect((await check({ role: 'KITCHEN', branchId: UUID })).errors).toHaveLength(0);
  });

  it('role SUPERADMIN falla con el mensaje esperado', async () => {
    const r = await check({ role: 'SUPERADMIN' });
    expect(r.props).toContain('role');
    expect(r.msgs).toContain('Este endpoint no puede crear SuperAdmin');
  });

  it.each(['CASHIER', 'owner', '', null, 5])('role inválido %p falla', async (role) => {
    expect((await check({ role })).props).toContain('role');
  });

  it('role ausente falla', async () => {
    expect((await check({}, ['role'])).props).toContain('role');
  });

  it('password: 7 falla, 8 y 72 pasan, 73 falla, no-string falla', async () => {
    expect((await check({ password: 'a'.repeat(7) })).props).toContain('password');
    expect((await check({ password: 'a'.repeat(8) })).props).not.toContain('password');
    expect((await check({ password: 'a'.repeat(72) })).props).not.toContain('password');
    expect((await check({ password: 'a'.repeat(73) })).props).toContain('password');
    expect((await check({ password: 12345678 })).props).toContain('password');
    expect((await check({}, ['password'])).props).toContain('password');
  });

  it('email se normaliza con trim y minúsculas', async () => {
    const r = await check({ email: '  Ana@Example.COM ' });
    expect(r.errors).toHaveLength(0);
    expect(r.dto.email).toBe('ana@example.com');
  });

  it('email inválido o vacío falla', async () => {
    expect((await check({ email: 'no-es-email' })).props).toContain('email');
    expect((await check({ email: '   ' })).props).toContain('email');
  });

  it('name: trim, vacío falla, >100 falla', async () => {
    expect((await check({ name: '  Ana  ' })).dto.name).toBe('Ana');
    expect((await check({ name: '   ' })).props).toContain('name');
    expect((await check({ name: 'a'.repeat(101) })).props).toContain('name');
  });

  it('branchId: omitido pasa; inválido falla', async () => {
    expect((await check({ role: 'KITCHEN' }, ['branchId'])).props).not.toContain('branchId');
    expect((await check({ branchId: 'no-uuid' })).props).toContain('branchId');
  });

  it('branchId null falla', async () => {
    expect((await check({ role: 'KITCHEN', branchId: null })).props).toContain('branchId');
  });

  it('restaurantId es obligatorio y UUID', async () => {
    expect((await check({}, ['restaurantId'])).props).toContain('restaurantId');
    expect((await check({ restaurantId: 'abc' })).props).toContain('restaurantId');
    expect((await check({ restaurantId: null })).props).toContain('restaurantId');
  });
});

describe('CreateAdminUserDto: roleProfileId', () => {
  it('roleProfileId reemplaza a role; sin ninguno falla; UUID inválido falla', async () => {
    expect((await check({ roleProfileId: UUID }, ['role'])).errors).toHaveLength(0);
    expect((await check({}, ['role'])).props).toContain('role');
    expect((await check({ roleProfileId: 'x' })).props).toContain('roleProfileId');
    expect((await check({ roleProfileId: UUID, role: 'SUPERADMIN' })).props).toContain('role');
  });
});
