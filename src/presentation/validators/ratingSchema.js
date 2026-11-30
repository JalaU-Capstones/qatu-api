import Joi from 'joi';

export const createRatingSchema = Joi.object({
  order_id: Joi.string().guid().required(),
  product_id: Joi.string().guid().optional(),
  seller_id: Joi.string().guid().optional(),
  rating: Joi.number().integer().min(1).max(5).required(),
  title: Joi.string().trim().max(120).allow('', null).optional(),
  comment: Joi.string().trim().max(2000).allow('', null).optional(),
})
  .xor('product_id', 'seller_id')
  .required();

export const ratingPaginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  timezone: Joi.string().optional(),
});

export const ratingIdParamSchema = Joi.object({
  id: Joi.string().guid().required(),
});

export const productRatingParamSchema = Joi.object({
  productId: Joi.string().guid().required(),
});

export const sellerRatingParamSchema = Joi.object({
  sellerId: Joi.string().guid().required(),
});
