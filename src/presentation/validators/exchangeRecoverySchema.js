import Joi from 'joi';

export const exchangeRecoverySchema = Joi.object({
  token_hash: Joi.string()
    .trim()
    .min(20)
    .max(512)
    .pattern(/^[A-Za-z0-9_-]+$/)
    .required()
    .messages({
      'string.empty': 'token_hash is required',
      'any.required': 'token_hash is required',
      'string.min': 'token_hash is invalid',
      'string.max': 'token_hash is invalid',
      'string.pattern.base': 'token_hash is invalid',
    }),
  type: Joi.string().valid('recovery').required().messages({
    'any.only': "type must be 'recovery'",
    'any.required': "type is required and must be 'recovery'",
    'string.empty': "type is required and must be 'recovery'",
  }),
}).options({ stripUnknown: true });

export default exchangeRecoverySchema;
