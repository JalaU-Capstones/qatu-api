'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        `
        alter table public.profiles
          add column if not exists average_rating numeric(3, 2) not null default 0
            check (average_rating between 0 and 5),
          add column if not exists ratings_count integer not null default 0
            check (ratings_count >= 0);

        alter table public.ratings
          drop constraint if exists ratings_target_check,
          add constraint ratings_target_check
            check ((product_id is not null and seller_id is null)
                or (product_id is null and seller_id is not null));

        create or replace function public.handle_product_rating()
        returns trigger
        language plpgsql
        security definer
        set search_path = public
        as $$
        declare
          target_product uuid;
          target_seller uuid;
        begin
          target_product := coalesce(new.product_id, old.product_id);
          target_seller := coalesce(new.seller_id, old.seller_id);

          if target_product is not null then
            update public.products
            set average_rating = coalesce((select round(avg(rating)::numeric, 2)
                                           from public.ratings
                                           where product_id = target_product), 0),
                ratings_count = (select count(*)
                                 from public.ratings
                                 where product_id = target_product),
                updated_at = now()
            where id = target_product;
          end if;

          if target_seller is null and target_product is not null then
            select seller_id into target_seller
            from public.products
            where id = target_product;
          end if;

          if target_seller is not null then
            update public.profiles
            set average_rating = coalesce((
                  select round(avg(rating)::numeric, 2)
                  from public.ratings
                  where seller_id = target_seller
                ), 0),
                ratings_count = (
                  select count(*)
                  from public.ratings
                  where seller_id = target_seller
                ),
                updated_at = now()
            where id = target_seller;
          end if;

          return coalesce(new, old);
        end;
        $$;

        drop trigger if exists on_rating_change on public.ratings;
        create trigger on_rating_change
          after insert or update or delete on public.ratings
          for each row execute function public.handle_product_rating();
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
        drop trigger if exists on_rating_change on public.ratings;
        drop function if exists public.handle_product_rating();

        alter table public.ratings
          drop constraint if exists ratings_target_check,
          add constraint ratings_target_check check (product_id is not null or seller_id is not null);

        alter table public.profiles
          drop column if exists ratings_count,
          drop column if exists average_rating;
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
