'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `
        ALTER TABLE public.audit_logs
          ADD COLUMN IF NOT EXISTS event_type text,
          ADD COLUMN IF NOT EXISTS outcome text,
          ADD COLUMN IF NOT EXISTS request_id text;

        ALTER TABLE public.audit_logs
          DROP CONSTRAINT IF EXISTS chk_audit_logs_event_type;
        ALTER TABLE public.audit_logs
          ADD CONSTRAINT chk_audit_logs_event_type
          CHECK (event_type IS NULL OR event_type IN (
            'security.authentication',
            'security.authorization',
            'security.account',
            'business.state',
            'admin.mutation',
            'admin.export'
          ));

        ALTER TABLE public.audit_logs
          DROP CONSTRAINT IF EXISTS chk_audit_logs_outcome;
        ALTER TABLE public.audit_logs
          ADD CONSTRAINT chk_audit_logs_outcome
          CHECK (outcome IS NULL OR outcome IN ('success', 'failure', 'denied'));

        CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON public.audit_logs (event_type, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_id ON public.audit_logs (created_at DESC, id DESC);
      `,
        { transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `
        DROP INDEX IF EXISTS public.idx_audit_logs_created_at_id;
        DROP INDEX IF EXISTS public.idx_audit_logs_event_type;
        ALTER TABLE public.audit_logs
          DROP CONSTRAINT IF EXISTS chk_audit_logs_outcome,
          DROP CONSTRAINT IF EXISTS chk_audit_logs_event_type,
          DROP COLUMN IF EXISTS request_id,
          DROP COLUMN IF EXISTS outcome,
          DROP COLUMN IF EXISTS event_type;
      `,
        { transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
