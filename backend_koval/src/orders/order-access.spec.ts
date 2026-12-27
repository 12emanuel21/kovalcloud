import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { assertCanSetStatus, assertOrderBranch, branchWhere } from './order-access';

describe('order-access', () => {
  it('cancelar exige orders.cancel además de orders.manage; otros estados no', () => {
    const manager = { role: Role.KITCHEN, permissions: ['orders.manage'] };
    expect(() => assertCanSetStatus(manager, 'PREPARING')).not.toThrow();
    expect(() => assertCanSetStatus(manager, undefined)).not.toThrow();
    expect(() => assertCanSetStatus(manager, 'CANCELLED')).toThrow(ForbiddenException);
    expect(() => assertCanSetStatus({ role: Role.OWNER }, 'CANCELLED')).toThrow(/orders\.cancel/);
    expect(() => assertCanSetStatus({ role: Role.OWNER, permissions: ['orders.manage', 'orders.cancel'] }, 'CANCELLED')).not.toThrow();
    expect(() => assertCanSetStatus({ role: Role.SUPERADMIN }, 'CANCELLED')).not.toThrow();
  });

  it('aislamiento por sede para cualquier perfil: otra sede = 404, sin sede ve todo', () => {
    expect(() => assertOrderBranch({ branchId: 'b-1' }, { branchId: 'b-1' })).not.toThrow();
    expect(() => assertOrderBranch({ branchId: 'b-1' }, { branchId: 'b-2' })).toThrow(NotFoundException);
    expect(() => assertOrderBranch({ branchId: 'b-1' }, { branchId: null })).toThrow(NotFoundException);
    expect(() => assertOrderBranch({ branchId: null }, { branchId: 'b-2' })).not.toThrow();
    expect(branchWhere({ branchId: 'b-1' })).toEqual({ branchId: 'b-1' });
    expect(branchWhere({})).toEqual({});
  });
});
