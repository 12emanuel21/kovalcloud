import { BadRequestException } from '@nestjs/common';
import { resolveProfileAssignment } from './admin-user-profile';
import { SYSTEM_PROFILES } from '../permissions/system-profiles';

const idOf = (slug: string) => SYSTEM_PROFILES.find((p) => p.slug === slug)!.id;

describe('resolveProfileAssignment', () => {
  const prisma = (profile: unknown) => ({ roleProfile: { findUnique: jest.fn().mockResolvedValue(profile) } }) as any;

  it('roleProfileId: el rol sale del baseRole del perfil', async () => {
    await expect(resolveProfileAssignment(prisma({ id: 'p', baseRole: 'KITCHEN' }), { roleProfileId: 'p' })).resolves.toEqual({ role: 'KITCHEN', roleProfileId: 'p' });
  });

  it('perfil inexistente o rol incoherente: 400', async () => {
    await expect(resolveProfileAssignment(prisma(null), { roleProfileId: 'p' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(resolveProfileAssignment(prisma({ id: 'p', baseRole: 'KITCHEN' }), { roleProfileId: 'p', role: 'OWNER' as any })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('solo role: perfil del sistema equivalente, sin consultar la BD', async () => {
    const p = prisma(null);
    await expect(resolveProfileAssignment(p, { role: 'OWNER' as any })).resolves.toEqual({ role: 'OWNER', roleProfileId: idOf('admin') });
    await expect(resolveProfileAssignment(p, { role: 'KITCHEN' as any }, { role: 'OWNER' as any })).resolves.toEqual({ role: 'KITCHEN', roleProfileId: idOf('cocina') });
    expect(p.roleProfile.findUnique).not.toHaveBeenCalled();
  });

  it('solo role igual al actual: conserva el perfil; nada: undefined', async () => {
    await expect(resolveProfileAssignment(prisma(null), { role: 'KITCHEN' as any }, { role: 'KITCHEN' as any })).resolves.toEqual({ role: 'KITCHEN' });
    await expect(resolveProfileAssignment(prisma(null), {})).resolves.toBeUndefined();
  });
});
