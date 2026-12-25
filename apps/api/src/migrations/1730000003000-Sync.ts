import { MigrationInterface, QueryRunner } from 'typeorm';
export class Sync1730000003000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TYPE product_source AS ENUM('wb','manual'); ALTER TABLE products ADD COLUMN source product_source NOT NULL DEFAULT 'wb';
 CREATE TABLE campaigns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wb_campaign_id varchar(64) UNIQUE NOT NULL,name varchar(500),type varchar(64),status varchar(64),payment_type varchar(64),daily_budget numeric(14,2),raw jsonb,synced_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE campaign_products(campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,product_id uuid REFERENCES products(id) ON DELETE CASCADE,PRIMARY KEY(campaign_id,product_id));
 CREATE TYPE sync_entity AS ENUM('products','campaigns','fullstats'); CREATE TYPE sync_status AS ENUM('running','success','failed');
 CREATE TABLE sync_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entity sync_entity NOT NULL,started_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,status sync_status NOT NULL DEFAULT 'running',fetched int NOT NULL DEFAULT 0,upserted int NOT NULL DEFAULT 0,error text,meta jsonb);
 CREATE UNIQUE INDEX sync_one_running ON sync_runs(entity) WHERE status='running'; CREATE INDEX ON sync_runs(entity,started_at); CREATE INDEX ON campaign_products(product_id);
 CREATE TABLE campaign_stats(campaign_id uuid REFERENCES campaigns(id) ON DELETE CASCADE,date_from date NOT NULL,date_to date NOT NULL,raw jsonb NOT NULL,synced_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(campaign_id,date_from,date_to));
 ALTER TABLE ab_tests RENAME COLUMN campaign_id TO wb_campaign_id; ALTER TABLE ab_tests ALTER COLUMN wb_campaign_id DROP NOT NULL;
 ALTER TABLE ab_tests ADD COLUMN campaign_id uuid REFERENCES campaigns(id);
 INSERT INTO campaigns(wb_campaign_id) SELECT DISTINCT wb_campaign_id FROM ab_tests WHERE wb_campaign_id IS NOT NULL AND wb_campaign_id <> 'unknown' ON CONFLICT DO NOTHING;
 UPDATE ab_tests t SET campaign_id=c.id FROM campaigns c WHERE c.wb_campaign_id=t.wb_campaign_id AND t.wb_campaign_id <> 'unknown';
 `);
  }
  async down(q: QueryRunner) {
    // Preserve the previous NOT NULL schema; up() ignores this legacy placeholder.
    await q.query(
      `UPDATE ab_tests t SET wb_campaign_id=c.wb_campaign_id FROM campaigns c WHERE t.campaign_id=c.id; ALTER TABLE ab_tests DROP COLUMN campaign_id; UPDATE ab_tests SET wb_campaign_id='unknown' WHERE wb_campaign_id IS NULL; ALTER TABLE ab_tests RENAME COLUMN wb_campaign_id TO campaign_id; ALTER TABLE ab_tests ALTER COLUMN campaign_id SET NOT NULL; DROP TABLE campaign_stats,campaign_products,campaigns,sync_runs; DROP TYPE sync_entity,sync_status; ALTER TABLE products DROP COLUMN source; DROP TYPE product_source;`,
    );
  }
}
