import {
  CannotBuyOwnProductError,
  EmptyCartError,
  ProductUnavailableError,
} from '../../domain/errors/CheckoutErrors.js';
import { buildOrderPlacedEvent } from '../../domain/events/OrderPlaced.js';
import {
  AUDIT_ACTIONS,
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
} from '../../domain/constants/auditLogEvents.js';
import { OrderDetailDTO } from '../dtos/OrderDTO.js';
import { assertNotAdmin } from '../utils/assertNotAdmin.js';

/**
 * Checkout: cart → order in one transaction (stock, payment, outbox event, empty cart).
 * Any failure rolls everything back and keeps the cart; RabbitMQ is never touched here.
 */
export class CreateOrderUseCase {
  constructor({
    transactionManager,
    cartRepository,
    inventoryService,
    pricingService,
    orderRepository,
    paymentRepository,
    outboxRepository,
    profileRepository,
    recordAuditEventUseCase,
  } = {}) {
    const dependencies = {
      transactionManager,
      cartRepository,
      inventoryService,
      pricingService,
      orderRepository,
      paymentRepository,
      outboxRepository,
    };
    for (const [name, dependency] of Object.entries(dependencies)) {
      if (!dependency) throw new Error(`${name} is required`);
    }

    this.transactionManager = transactionManager;
    this.cartRepository = cartRepository;
    this.inventoryService = inventoryService;
    this.pricingService = pricingService;
    this.orderRepository = orderRepository;
    this.paymentRepository = paymentRepository;
    this.outboxRepository = outboxRepository;
    this.profileRepository = profileRepository;
    this.recordAuditEventUseCase = recordAuditEventUseCase;
  }

  async execute(requestDto) {
    await assertNotAdmin(
      this.profileRepository,
      requestDto.buyerId,
      'Administrators cannot create orders'
    );

    const order = await this.transactionManager.run(async (transaction) => {
      const lines = await this.cartRepository.findCheckoutLines(requestDto.buyerId, {
        transaction,
      });
      if (lines.length === 0) {
        throw new EmptyCartError();
      }

      const ownProduct = lines.find(
        (line) => (line.sellerId ?? line.seller_id) === requestDto.buyerId
      );
      if (ownProduct) {
        throw new CannotBuyOwnProductError(ownProduct.name);
      }

      const unavailable = lines.find((line) => !line.isAvailable);
      if (unavailable) {
        throw new ProductUnavailableError({
          productId: unavailable.productId,
          productName: unavailable.name,
        });
      }

      const pricing = this.pricingService.calculate(lines);

      await this.inventoryService.reserve(lines, { transaction });

      const created = await this.orderRepository.createWithItems(
        {
          buyerId: requestDto.buyerId,
          ...pricing,
          shippingAddress: requestDto.shippingAddress,
          notes: requestDto.notes,
          items: lines.map((line) => ({
            productId: line.productId,
            productName: line.name,
            productImagePath: line.imagePath,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
          })),
        },
        { transaction }
      );

      await this.paymentRepository.createPending(
        {
          orderId: created.id,
          amount: created.total,
          currency: created.currency,
          method: requestDto.paymentMethod,
        },
        { transaction }
      );

      await this.outboxRepository.enqueue(
        buildOrderPlacedEvent({ order: created, sellerIds: lines.map((line) => line.sellerId) }),
        { transaction }
      );

      await this.cartRepository.clearCart(requestDto.buyerId, { transaction });

      if (this.recordAuditEventUseCase) {
        await this.recordAuditEventUseCase.execute(
          {
            actor_id: requestDto.buyerId,
            event_type: AUDIT_EVENT_TYPES.BUSINESS_STATE,
            action: AUDIT_ACTIONS.ORDER_CREATED,
            entity_type: 'order',
            entity_id: created.id,
            outcome: AUDIT_OUTCOMES.SUCCESS,
            changes: { status: created.status ?? 'pending' },
          },
          { transaction }
        );
      }

      return created;
    });

    return {
      data: new OrderDetailDTO(order).toJSON(),
      meta: { timestamp: new Date().toISOString() },
    };
  }
}
