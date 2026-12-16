import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRestaurantDto } from './create-restaurant.dto';
import { UpdateRestaurantDto } from './update-restaurant.dto';

const base = { name: 'Local', ownerEmail: 'a@b.co', ownerPassword: '123456', planId: 'p' };
const errorsFor = async (cls: any, data: any, prop: string) =>
  (await validate(plainToInstance(cls, data))).filter((e) => e.property === prop);

describe('slug / subdominio del restaurante', () => {
  it.each(['mi-local', 'a', 'local123', 'a'.repeat(63)])('acepta "%s"', async (slug) => {
    expect(await errorsFor(CreateRestaurantDto, { ...base, slug }, 'slug')).toHaveLength(0);
  });

  it.each(['-local', 'local-', 'mi local', 'mi_local', 'local.com', '../x', 'ñandú', 'a'.repeat(64), ''])('rechaza "%s"', async (slug) => {
    expect(await errorsFor(CreateRestaurantDto, { ...base, slug }, 'slug')).not.toHaveLength(0);
  });

  it.each(['admin', 'api', 'login', 'dashboard', 'menu', 'kitchen', 'kds', 'ticket', 'feedback', 'uploads', 'videos', 'www', 'app', 'ADMIN'])(
    'rechaza la reservada "%s" en slug y subdomain',
    async (word) => {
      expect(await errorsFor(CreateRestaurantDto, { ...base, slug: word }, 'slug')).not.toHaveLength(0);
      expect(await errorsFor(CreateRestaurantDto, { ...base, slug: 'ok', subdomain: word }, 'subdomain')).not.toHaveLength(0);
    },
  );

  it('normaliza a minúsculas y recorta espacios', async () => {
    const dto = plainToInstance(CreateRestaurantDto, { ...base, slug: '  Mi-Local ', subdomain: 'Mi-Local' });
    expect(dto.slug).toBe('mi-local');
    expect(dto.subdomain).toBe('mi-local');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('el PATCH sin slug no falla y con slug inválido sí', async () => {
    expect(await errorsFor(UpdateRestaurantDto, { description: 'x' }, 'slug')).toHaveLength(0);
    expect(await errorsFor(UpdateRestaurantDto, { slug: 'Mal Slug!' }, 'slug')).not.toHaveLength(0);
    expect(await errorsFor(UpdateRestaurantDto, { slug: 'menu' }, 'slug')).not.toHaveLength(0);
  });
});
