import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { assertMetaCredentialsAccess } from './meta-credentials-access';

describe('assertMetaCredentialsAccess (PATCH /restaurants/:id)', () => {
  const editor = { role: Role.OWNER, permissions: ['settings.edit'] };
  it('settings.edit basta para la identidad del local', () => {
    expect(() => assertMetaCredentialsAccess(editor, { phone: '1' } as any)).not.toThrow();
  });
  it('tocar credenciales de Meta exige además whatsapp.manage', () => {
    expect(() => assertMetaCredentialsAccess(editor, { whatsappToken: 'x' })).toThrow(ForbiddenException);
    expect(() => assertMetaCredentialsAccess(editor, { metaAppSecret: '' })).toThrow(ForbiddenException);
    expect(() => assertMetaCredentialsAccess({ ...editor, permissions: ['settings.edit', 'whatsapp.manage'] }, { whatsappToken: 'x' })).not.toThrow();
  });
  it('SUPERADMIN pasa siempre', () => {
    expect(() => assertMetaCredentialsAccess({ role: Role.SUPERADMIN }, { whatsappPhoneId: 'x' })).not.toThrow();
  });
});
