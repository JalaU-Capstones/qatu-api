import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const docsDir = path.resolve(__dirname, '..');

describe('OpenAPI Specification - Admin Tag Deduplication and 403 Forbidden', () => {
  const loadYaml = (relativePath) => {
    const fullPath = path.join(docsDir, relativePath);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return load(fs.readFileSync(fullPath, 'utf8'));
  };

  describe('Tag Deduplication for Admin Endpoints', () => {
    it('ensures admin seller application endpoints in admin.yaml are tagged only as admin', () => {
      const adminDoc = loadYaml('paths/admin.yaml');

      expect(adminDoc.sellerApplications.get.tags).toEqual(['admin']);
      expect(adminDoc.sellerApplications.get.tags).not.toContain('seller-applications');

      expect(adminDoc.reviewSellerApplication.patch.tags).toEqual(['admin']);
      expect(adminDoc.reviewSellerApplication.patch.tags).not.toContain('seller-applications');
    });

    it('ensures admin category endpoints in categories.yaml are tagged only as admin', () => {
      const categoriesDoc = loadYaml('paths/categories.yaml');

      expect(categoriesDoc.adminCreate.post.tags).toEqual(['admin']);
      expect(categoriesDoc.adminCreate.post.tags).not.toContain('categories');

      expect(categoriesDoc.adminUpdate.patch.tags).toEqual(['admin']);
      expect(categoriesDoc.adminUpdate.patch.tags).not.toContain('categories');

      expect(categoriesDoc.adminDelete.delete.tags).toEqual(['admin']);
      expect(categoriesDoc.adminDelete.delete.tags).not.toContain('categories');
    });

    it('preserves categories tag on the public category listing endpoint', () => {
      const categoriesDoc = loadYaml('paths/categories.yaml');
      expect(categoriesDoc.list.get.tags).toEqual(['categories']);
    });
  });

  describe('403 Forbidden Documentation for Admin Restrictions', () => {
    it('documents 403 Forbidden response across all cart endpoints in cart.yaml', () => {
      const cartDoc = loadYaml('paths/cart.yaml');

      // GET /cart
      expect(cartDoc.getOrClear.get.responses['403']).toBeDefined();
      expect(cartDoc.getOrClear.get.responses['403'].$ref).toContain('Forbidden');

      // DELETE /cart
      expect(cartDoc.getOrClear.delete.responses['403']).toBeDefined();
      expect(cartDoc.getOrClear.delete.responses['403'].$ref).toContain('Forbidden');

      // POST /cart/items
      expect(cartDoc.add.post.responses['403']).toBeDefined();
      expect(cartDoc.add.post.responses['403'].$ref).toContain('Forbidden');

      // PATCH /cart/items/{cartItemId}
      expect(cartDoc.updateOrRemove.patch.responses['403']).toBeDefined();
      expect(cartDoc.updateOrRemove.patch.responses['403'].$ref).toContain('Forbidden');

      // DELETE /cart/items/{cartItemId}
      expect(cartDoc.updateOrRemove.delete.responses['403']).toBeDefined();
      expect(cartDoc.updateOrRemove.delete.responses['403'].$ref).toContain('Forbidden');
    });

    it('documents 403 Forbidden response on createOrder in orders.yaml with admin restriction', () => {
      const ordersDoc = loadYaml('paths/orders.yaml');
      const createOrder403 = ordersDoc.listOrCreate.post.responses['403'];

      expect(createOrder403).toBeDefined();
      expect(createOrder403.description).toContain('administrators cannot create orders');
      expect(createOrder403.content['application/json'].examples.adminForbidden).toBeDefined();
      expect(
        createOrder403.content['application/json'].examples.adminForbidden.value.error.message
      ).toBe('Administrators cannot create orders');
    });

    it('documents 403 Forbidden response across product CRUD endpoints in products.yaml', () => {
      const productsDoc = loadYaml('paths/products.yaml');

      // POST /products (create)
      expect(productsDoc.create.post.responses['403']).toBeDefined();

      // PATCH /products/{productId} (update)
      expect(productsDoc.update.patch.responses['403']).toBeDefined();

      // DELETE /products/{productId} (delete)
      expect(productsDoc.delete.delete.responses['403']).toBeDefined();

      // PATCH /products/{productId}/publish (publish)
      expect(productsDoc.publish.patch.responses['403']).toBeDefined();
      expect(
        productsDoc.publish.patch.responses['403'].content['application/json'].examples
          .adminForbidden
      ).toBeDefined();

      // PATCH /products/{productId}/unpublish (unpublish)
      expect(productsDoc.unpublish.patch.responses['403']).toBeDefined();
      expect(
        productsDoc.unpublish.patch.responses['403'].content['application/json'].examples
          .adminForbidden
      ).toBeDefined();

      // GET /seller/products (sellerList)
      expect(productsDoc.sellerList.get.responses['403']).toBeDefined();
    });

    it('documents 403 Forbidden response across product image management endpoints in product-images.yaml', () => {
      const productImagesDoc = loadYaml('paths/product-images.yaml');

      // POST /products/{productId}/images (upload)
      expect(productImagesDoc.upload.post.responses['403']).toBeDefined();
      expect(
        productImagesDoc.upload.post.responses['403'].content['application/json'].examples
          .adminForbidden
      ).toBeDefined();

      // DELETE /products/{productId}/images/{imageId} (deleteImage)
      expect(productImagesDoc.deleteImage.delete.responses['403']).toBeDefined();
    });

    it('documents admin restriction example in the shared Forbidden error response component', () => {
      const errorsDoc = loadYaml('components/responses/errors.yaml');
      const forbiddenResponse = errorsDoc.Forbidden;

      expect(forbiddenResponse).toBeDefined();
      expect(forbiddenResponse.description).toContain('administrators are restricted');
      expect(forbiddenResponse.content['application/json'].examples.adminRestricted).toBeDefined();
      expect(
        forbiddenResponse.content['application/json'].examples.adminRestricted.value.error.code
      ).toBe('FORBIDDEN');
    });
  });
});
