import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { authenticator } from 'otplib';
import { AuthService, LOGIN_TWO_FACTOR_INVALID } from './auth.service';
import { LOGIN_FAILURE_WINDOW_MS, LOGIN_LOCK_MS, LOGIN_MAX_FAILURES, LoginAttempts } from './login-attempts';

// bcrypt real, con compare observable (el namespace importado no admite jest.spyOn)
jest.mock('bcrypt', () => {
  const actual = jest.requireActual('bcrypt');
  return { ...actual, compare: jest.fn(actual.compare) };
});

process.env.JWT_SECRET = 'test-jwt-secret';
const jwt = new JwtService({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '7d' } });

describe('LoginAttempts: bloqueo temporal por correo', () => {
  let clock: number;
  let attempts: LoginAttempts;
  beforeEach(() => {
    clock = 0;
    attempts = new LoginAttempts(() => clock);
  });
  const fail = (n: number, key = 'a@x.co') => {
    for (let i = 0; i < n; i++) attempts.recordFailure(key);
  };

  it(`bloquea al fallo ${LOGIN_MAX_FAILURES} dentro de la ventana y desbloquea al vencer`, () => {
    fail(LOGIN_MAX_FAILURES - 1);
    expect(attempts.lockedFor('a@x.co')).toBe(0);
    fail(1);
    expect(attempts.lockedFor('a@x.co')).toBe(LOGIN_LOCK_MS);
    expect(attempts.lockedFor('otro@x.co')).toBe(0);
    clock += LOGIN_LOCK_MS;
    expect(attempts.lockedFor('a@x.co')).toBe(0);
  });

  it('fallos espaciados más que la ventana no se acumulan', () => {
    fail(LOGIN_MAX_FAILURES - 1);
    clock += LOGIN_FAILURE_WINDOW_MS + 1;
    fail(LOGIN_MAX_FAILURES - 1);
    expect(attempts.lockedFor('a@x.co')).toBe(0);
  });

  it('un login exitoso limpia el contador', () => {
    fail(LOGIN_MAX_FAILURES - 1);
    attempts.reset('a@x.co');
    fail(LOGIN_MAX_FAILURES - 1);
    expect(attempts.lockedFor('a@x.co')).toBe(0);
  });
});

describe('Login: correo inexistente y bloqueo por cuenta', () => {
  let prisma: any;
  let service: AuthService;
  let passwordHash: string;
  const SECRET = authenticator.generateSecret();

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('clave-correcta-123', 4);
  });

  const user = (fields: Record<string, unknown> = {}) => ({
    id: 'user-1',
    email: 'dueno@koval.test',
    name: 'Dueño',
    password: passwordHash,
    role: Role.OWNER,
    restaurantId: 'rest-1',
    isActive: true,
    isTwoFactorEnabled: false,
    twoFactorSecret: null,
    restaurant: null,
    ...fields,
  });

  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn() } };
    service = new AuthService(prisma, jwt);
  });

  const login = (body: Record<string, unknown> = {}) =>
    service.login({ email: 'Dueno@Koval.test ', password: 'clave-correcta-123', ...body } as any);

  it('correo inexistente: también ejecuta bcrypt (mismo tiempo) y responde el mismo 401 genérico', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const compare = bcrypt.compare as unknown as jest.Mock;
    compare.mockClear();
    const error = await login().catch((e) => e);
    expect(compare).toHaveBeenCalledTimes(1);
    // Contra un hash del mismo costo que las contraseñas reales
    expect(String(compare.mock.calls[0][1])).toMatch(/^\$2[aby]\$10\$/);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(error.message).toBe('Credenciales incorrectas (correo o contraseña no válidos)');
  });

  it(`${LOGIN_MAX_FAILURES} contraseñas incorrectas bloquean la cuenta (429) aunque luego llegue la correcta`, async () => {
    prisma.user.findUnique.mockResolvedValue(user());
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      await expect(login({ password: `mala-${i}` })).rejects.toBeInstanceOf(UnauthorizedException);
    }
    const error = await login().catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(error.message).toContain('Demasiados intentos fallidos');
    // Bloqueado antes de consultar la BD
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(LOGIN_MAX_FAILURES);
  });

  it('el bloqueo de un correo inexistente se comporta igual (no revela si la cuenta existe)', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) await login().catch(() => undefined);
    const error = await login().catch((e) => e);
    expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
  });

  it('códigos 2FA incorrectos también cuentan para el bloqueo', async () => {
    prisma.user.findUnique.mockResolvedValue(user({ isTwoFactorEnabled: true, twoFactorSecret: SECRET }));
    const valid = authenticator.generate(SECRET);
    const wrong = String((Number(valid) + 500_000) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      const error = await login({ totpCode: wrong }).catch((e) => e);
      expect(error.getResponse()).toMatchObject({ code: LOGIN_TWO_FACTOR_INVALID });
    }
    const error = await login({ totpCode: authenticator.generate(SECRET) }).catch((e) => e);
    expect(error.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
  });

  it('un login correcto reinicia el contador (los fallos viejos no se suman a los nuevos)', async () => {
    prisma.user.findUnique.mockResolvedValue(user());
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) await login({ password: 'mala' }).catch(() => undefined);
    await expect(login()).resolves.toHaveProperty('accessToken');
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) await login({ password: 'mala' }).catch(() => undefined);
    await expect(login()).resolves.toHaveProperty('accessToken');
  });
});
