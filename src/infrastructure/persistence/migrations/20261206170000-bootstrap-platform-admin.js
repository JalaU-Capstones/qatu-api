'use strict';

/**
 * The first admin cannot be inserted through PostgREST.
 * user_roles policies allow writes only when the caller is already an admin,
 * and handle_new_user already inserted the buyer row.
 * This function runs as the table owner and is executable only by service_role.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `
        create or replace function public.bootstrap_platform_admin(
          target_user_id uuid,
          target_username text,
          target_full_name text,
          target_email text
        )
        returns void
        language plpgsql
        security definer
        set search_path = public
        as $$
        declare
          admin_role_id smallint;
          buyer_role_id smallint;
        begin
          if target_user_id is null then
            raise exception 'auth user is required';
          end if;

          if not exists (select 1 from auth.users where id = target_user_id) then
            raise exception 'auth user does not exist';
          end if;

          insert into public.profiles (id, username, full_name, email)
          values (target_user_id, target_username, target_full_name, target_email)
          on conflict (id) do update set
            username = excluded.username,
            full_name = excluded.full_name,
            email = excluded.email;

          select id into admin_role_id from public.roles where name = 'admin';
          if admin_role_id is null then
            raise exception 'admin role is missing';
          end if;

          insert into public.user_roles (profile_id, role_id)
          values (target_user_id, admin_role_id)
          on conflict (profile_id, role_id) do nothing;

          select id into buyer_role_id from public.roles where name = 'buyer';
          if buyer_role_id is not null then
            insert into public.user_roles (profile_id, role_id)
            values (target_user_id, buyer_role_id)
            on conflict (profile_id, role_id) do nothing;
          end if;
        end;
        $$;

        revoke all on function public.bootstrap_platform_admin(uuid, text, text, text) from public;

        do $$
        begin
          if exists (select 1 from pg_roles where rolname = 'service_role') then
            grant execute on function public.bootstrap_platform_admin(uuid, text, text, text)
              to service_role;
          end if;
        end $$;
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
        drop function if exists public.bootstrap_platform_admin(uuid, text, text, text);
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
