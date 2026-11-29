import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto';
import { PROMOTION_PLACEHOLDER, PROMOTION_TEMPLATES } from './promotion-templates';

type PromotionFields = Partial<CreatePromotionDto>;

/** CRUD de las promociones "gancho" de un local (siempre dentro de su restaurantId) */
@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  templates() {
    return PROMOTION_TEMPLATES;
  }

  list(restaurantId: string) {
    return this.prisma.promotion.findMany({ where: { restaurantId }, orderBy: { createdAt: 'desc' } });
  }

  async create(restaurantId: string, dto: CreatePromotionDto) {
    const data = this.validated(dto);
    return this.prisma.promotion.create({
      data: {
        restaurantId,
        title: dto.title,
        messageTemplate: dto.messageTemplate,
        triggerType: dto.triggerType,
        categoryName: data.categoryName ?? null,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async update(restaurantId: string, promotionId: string, dto: UpdatePromotionDto) {
    const current = await this.find(restaurantId, promotionId);
    // Las reglas (categoría obligatoria en ON_CATEGORY, sin [corchetes]) se validan sobre el resultado
    this.validated({ ...current, ...dto });
    const data: PromotionFields = { ...dto };
    const trigger = dto.triggerType ?? current.triggerType;
    if (trigger !== 'ON_CATEGORY') data.categoryName = null;
    return this.prisma.promotion.update({ where: { id: current.id }, data });
  }

  async remove(restaurantId: string, promotionId: string) {
    const current = await this.find(restaurantId, promotionId);
    await this.prisma.promotion.delete({ where: { id: current.id } });
    return { id: current.id, deleted: true };
  }

  private async find(restaurantId: string, promotionId: string) {
    const promotion = await this.prisma.promotion.findFirst({ where: { id: promotionId, restaurantId } });
    if (!promotion) throw new NotFoundException('La promoción no existe');
    return promotion;
  }

  /** ON_CATEGORY necesita categoría; el texto de una plantilla no se guarda con [corchetes] sin llenar */
  private validated(fields: { triggerType?: string; categoryName?: string | null; messageTemplate?: string }) {
    const categoryName = fields.categoryName?.trim() || null;
    if (fields.triggerType === 'ON_CATEGORY' && !categoryName) {
      throw new BadRequestException('Elige la categoría que dispara la promoción (ej. Salchipapas)');
    }
    if (fields.messageTemplate && PROMOTION_PLACEHOLDER.test(fields.messageTemplate)) {
      throw new BadRequestException('Reemplaza el texto entre [corchetes] con los datos de tu promoción');
    }
    return { categoryName: fields.triggerType === 'ON_CATEGORY' ? categoryName : null };
  }
}
