import Joi from 'joi';
import { Password } from '../../domain/value-objects/Password.js';

const passwordSchema = Joi.string()
  .required()
  .custom((value, helpers) => {
    if (!Password.isValid(value)) {
      return helpers.message(Password.REQUIREMENTS_MESSAGE);
    }
    return value;
  })
  .messages({
    'string.empty': Password.REQUIREMENTS_MESSAGE,
    'any.required': Password.REQUIREMENTS_MESSAGE,
  });

export const resetPasswordSchema = Joi.object({
  new_password: passwordSchema,
  confirm_password: Joi.string().required().valid(Joi.ref('new_password')).messages({
    'any.only': 'Passwords do not match',
    'string.empty': 'confirm_password is required',
    'any.required': 'confirm_password is required',
  }),
}).options({ stripUnknown: true });

export default resetPasswordSchema;
