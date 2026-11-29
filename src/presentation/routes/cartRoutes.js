import { Router } from 'express';
import { AddToCartUseCase } from '../../application/use-cases/AddToCartUseCase.js';
import { ClearCartUseCase } from '../../application/use-cases/ClearCartUseCase.js';
import { GetCartUseCase } from '../../application/use-cases/GetCartUseCase.js';
import { RemoveCartItemUseCase } from '../../application/use-cases/RemoveCartItemUseCase.js';
import { UpdateCartItemUseCase } from '../../application/use-cases/UpdateCartItemUseCase.js';
import { CartRepository } from '../../infrastructure/persistence/repositories/CartRepository.js';
import { ProductRepository } from '../../infrastructure/persistence/repositories/ProductRepository.js';
import { ProfileRepository } from '../../infrastructure/persistence/repositories/ProfileRepository.js';
import { CartController } from '../controllers/CartController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { blockAdminRole } from '../middleware/blockAdminRole.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { addToCartSchema } from '../validators/addToCartSchema.js';
import { getCartQuerySchema } from '../validators/getCartQuerySchema.js';
import { updateCartItemSchema } from '../validators/updateCartItemSchema.js';

export function createCartRouter({
  cartRepository = new CartRepository(),
  productRepository = new ProductRepository(),
  profileRepository = new ProfileRepository(),
  addToCartUseCase,
  updateCartItemUseCase,
  removeCartItemUseCase,
  clearCartUseCase,
  getCartUseCase,
  cartController,
} = {}) {
  const router = Router();

  const addUC =
    addToCartUseCase ||
    new AddToCartUseCase({ cartRepository, productRepository, profileRepository });
  const updateUC =
    updateCartItemUseCase ||
    new UpdateCartItemUseCase({ cartRepository, productRepository, profileRepository });
  const removeUC =
    removeCartItemUseCase || new RemoveCartItemUseCase({ cartRepository, profileRepository });
  const clearUC = clearCartUseCase || new ClearCartUseCase({ cartRepository, profileRepository });
  const getUC = getCartUseCase || new GetCartUseCase({ cartRepository, profileRepository });

  const controller =
    cartController ||
    new CartController({
      addToCartUseCase: addUC,
      updateCartItemUseCase: updateUC,
      removeCartItemUseCase: removeUC,
      clearCartUseCase: clearUC,
      getCartUseCase: getUC,
    });

  const blockAdmin = blockAdminRole({
    profileRepository,
    message: 'Administrators cannot perform cart operations',
  });

  router.post(
    '/items',
    authMiddleware,
    blockAdmin,
    validateRequest(addToCartSchema, { source: 'body' }),
    (req, res, next) => controller.addItem(req, res, next)
  );

  router.patch(
    '/items/:id',
    authMiddleware,
    blockAdmin,
    validateRequest(updateCartItemSchema, { source: 'body' }),
    (req, res, next) => controller.updateItem(req, res, next)
  );

  router.delete('/items/:id', authMiddleware, blockAdmin, (req, res, next) =>
    controller.removeItem(req, res, next)
  );

  router.delete('/', authMiddleware, blockAdmin, (req, res, next) =>
    controller.clearCart(req, res, next)
  );

  router.get(
    '/',
    authMiddleware,
    blockAdmin,
    validateRequest(getCartQuerySchema, { source: 'query' }),
    (req, res, next) => controller.getCart(req, res, next)
  );

  return router;
}

export const cartRouter = createCartRouter();
