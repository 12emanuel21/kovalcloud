-- Perfiles de rol: permisos granulares por usuario (aditivo; el enum Role no cambia).
-- Los ids y permisos de los perfiles del sistema son los de src/permissions/system-profiles.ts.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "roleProfileId" TEXT;

-- CreateTable
CREATE TABLE "RoleProfile" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseRole" "Role" NOT NULL,
    "homePath" TEXT NOT NULL,
    "permissions" TEXT[],
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoleProfile_slug_key" ON "RoleProfile"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "RoleProfile_name_key" ON "RoleProfile"("name");

-- CreateIndex
CREATE INDEX "User_roleProfileId_idx" ON "User"("roleProfileId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleProfileId_fkey" FOREIGN KEY ("roleProfileId") REFERENCES "RoleProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Perfiles del sistema (ids fijos; idempotente por slug)
INSERT INTO "RoleProfile" ("id", "slug", "name", "description", "baseRole", "homePath", "permissions", "isSystem", "updatedAt") VALUES
  ('6f1c0a10-0000-4000-8000-000000000001', 'admin', 'Administrador', 'Acceso total al restaurante', 'OWNER', '/dashboard',
    ARRAY['dashboard.view','reports.view','orders.view','orders.manage','orders.cancel','pos.use','kds.view','menu.view','menu.edit','inventory.manage','chats.view','chats.reply','whatsapp.manage','qr.manage','reservations.manage','settings.edit','team.manage','support.use']::text[],
    true, now()),
  ('6f1c0a10-0000-4000-8000-000000000002', 'caja', 'Caja', 'Cobro y toma de pedidos en caja', 'KITCHEN', '/caja',
    ARRAY['pos.use','orders.view','orders.manage','menu.view']::text[],
    true, now()),
  ('6f1c0a10-0000-4000-8000-000000000003', 'cocina', 'Cocina', 'Pantalla de cocina y preparación de pedidos', 'KITCHEN', '/kitchen',
    ARRAY['kds.view','orders.view','orders.manage','menu.view','inventory.manage']::text[],
    true, now())
ON CONFLICT ("slug") DO NOTHING;

-- Backfill: los usuarios existentes reciben el perfil que equivale a su rol (SUPERADMIN queda en NULL)
UPDATE "User" SET "roleProfileId" = (SELECT "id" FROM "RoleProfile" WHERE "slug" = 'admin')
WHERE "role" = 'OWNER' AND "roleProfileId" IS NULL;

UPDATE "User" SET "roleProfileId" = (SELECT "id" FROM "RoleProfile" WHERE "slug" = 'cocina')
WHERE "role" = 'KITCHEN' AND "roleProfileId" IS NULL;
