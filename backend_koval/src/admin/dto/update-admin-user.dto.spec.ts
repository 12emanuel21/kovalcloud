import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateAdminUserDto } from './update-admin-user.dto';

const errorsOf = async (body: object) => (await validate(plainToInstance(UpdateAdminUserDto, body))).map((e) => e.property);

describe('UpdateAdminUserDto', () => {
  it.each(['name', 'email', 'role', 'isActive'])('%s: null falla la validación', async (field) => {
    expect(await errorsOf({ [field]: null })).toContain(field);
  });

  it('branchId: null es válido (quita la sede)', async () => {
    expect(await errorsOf({ branchId: null })).toEqual([]);
  });

  it('campos omitidos o válidos pasan', async () => {
    expect(await errorsOf({})).toEqual([]);
    expect(await errorsOf({ name: 'Ana', email: 'A@X.co', role: 'OWNER', isActive: false })).toEqual([]);
  });
});
