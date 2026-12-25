import { MigrationInterface, QueryRunner } from 'typeorm';
export class Products1730000001000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nm_id varchar(32) UNIQUE NOT NULL,vendor_code varchar(255),name varchar(500),brand varchar(255),photos jsonb NOT NULL DEFAULT '[]',wb_url text,raw jsonb,fetched_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()); CREATE INDEX ON products(name); CREATE INDEX ON products(vendor_code);`,
    );
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE products');
  }
}
