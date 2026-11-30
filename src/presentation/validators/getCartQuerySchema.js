import Joi from 'joi';

export const getCartQuerySchema = Joi.object({
  include: Joi.string().valid('product').optional(),
  timezone: Joi.string().optional(),
}).unknown(false);
