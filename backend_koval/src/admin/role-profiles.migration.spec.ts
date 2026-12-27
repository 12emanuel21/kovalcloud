import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { SYSTEM_PROFILES } from '../permissions/system-profiles';

const dir = join(__dirname, '../../prisma/migrations');
const folder = readdirSync(dir).find((f) => f.endsWith('_role_profiles'))!;
const raw = readFileSync(join(dir, folder, 'migration.sql'), 'utf8');
// Sin comentarios para no dar falsos positivos con palabras del texto
const sql = raw.replace(/--.*$/gm, '');

describe('migración role_profiles: aditiva y segura', () => {
  it('existe y se ubica en el nombre esperado', () => {
    expect(folder).toBe('20261227090000_role_profiles');
  });

  it('sin DROP, DELETE, TRUNCATE ni RENAME', () => {
    for (const re of [/\bDROP\b/i, /\bDELETE\s+FROM\b/i, /\bTRUNCATE\b/i, /\bRENAME\b/i]) expect(sql).not.toMatch(re);
  });

  it('no endurece columnas existentes: sin SET NOT NULL ni ALTER COLUMN', () => {
    expect(sql).not.toMatch(/SET\s+NOT\s+NULL/i);
    expect(sql).not.toMatch(/ALTER\s+COLUMN/i);
  });

  it('la columna nueva de User es nullable (ADD COLUMN sin NOT NULL)', () => {
    const add = sql.match(/ALTER TABLE "User" ADD COLUMN[^;]*;/)![0];
    expect(add).not.toMatch(/NOT NULL/i);
  });

  it('la FK es RESTRICT (no borra usuarios al borrar un perfil)', () => {
    expect(sql).toMatch(/"User_roleProfileId_fkey"[^;]*ON DELETE RESTRICT/);
  });

  it('todo INSERT es idempotente con ON CONFLICT', () => {
    const inserts = sql.match(/INSERT INTO/gi) ?? [];
    expect(inserts.length).toBeGreaterThan(0);
    expect((sql.match(/ON CONFLICT/gi) ?? []).length).toBe(inserts.length);
  });

  it('todo UPDATE de backfill filtra "roleProfileId" IS NULL y solo toca User', () => {
    const updates = sql.match(/^UPDATE\b[^;]*;/gim) ?? [];
    expect(updates.length).toBeGreaterThan(0);
    for (const u of updates) {
      expect(u).toMatch(/^UPDATE "User"/);
      expect(u).toMatch(/"roleProfileId" IS NULL/);
    }
  });

  it('SUPERADMIN no se rellena y cada perfil del sistema coincide con system-profiles', () => {
    expect(sql).not.toMatch(/"role"\s*=\s*'SUPERADMIN'/);
    for (const p of SYSTEM_PROFILES) {
      expect(sql).toContain(`'${p.id}', '${p.slug}', '${p.name}'`);
      expect(sql).toContain(`'${p.baseRole}', '${p.homePath}'`);
    }
  });
});
