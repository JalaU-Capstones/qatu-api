export class AdminAuditLogController {
  /**
   * @param {Object} options
   * @param {import('../../application/use-cases/ListAuditLogsUseCase.js').ListAuditLogsUseCase} options.listAuditLogsUseCase
   */
  constructor({ listAuditLogsUseCase } = {}) {
    if (!listAuditLogsUseCase) {
      throw new Error('listAuditLogsUseCase is required');
    }
    this.listAuditLogsUseCase = listAuditLogsUseCase;
  }

  /**
   * Handler for GET /v1/admin/audit-logs
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async list(req, res, next) {
    try {
      const query = req.validatedQuery || {};
      const result = await this.listAuditLogsUseCase.execute(query);
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  }
}
