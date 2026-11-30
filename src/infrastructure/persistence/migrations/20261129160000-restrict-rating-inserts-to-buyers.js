'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `
        drop policy if exists "Only buyer accounts can insert ratings" on public.ratings;
        create policy "Only buyer accounts can insert ratings"
        on public.ratings as restrictive
        for insert
        to authenticated
        with check (
          exists (
            select 1
            from public.user_roles ur
            join public.roles r on r.id = ur.role_id
            where ur.profile_id = (select auth.uid())
              and r.name = 'buyer'
          )
          and not exists (
            select 1
            from public.user_roles ur
            join public.roles r on r.id = ur.role_id
            where ur.profile_id = (select auth.uid())
              and r.name in ('seller', 'admin')
          )
        );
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
        `drop policy if exists "Only buyer accounts can insert ratings" on public.ratings;`,
        { transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
