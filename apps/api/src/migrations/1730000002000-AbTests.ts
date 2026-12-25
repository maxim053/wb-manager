import { MigrationInterface, QueryRunner } from 'typeorm';
export class AbTests1730000002000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TYPE ab_strategy AS ENUM('daily','impressions'); CREATE TYPE ab_status AS ENUM('draft','running','paused','completed','insufficient'); CREATE TYPE ab_upload_status AS ENUM('pending','uploaded','failed','skipped');
 CREATE TABLE ab_tests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,campaign_id varchar(64) NOT NULL,name varchar(255) NOT NULL,hypothesis text,strategy ab_strategy NOT NULL,status ab_status NOT NULL DEFAULT 'draft',start_date date,end_date date,control_hours integer NOT NULL DEFAULT 1 CHECK(control_hours>=1),min_impressions integer NOT NULL DEFAULT 1000 CHECK(min_impressions>0),wilson_z numeric(4,2) NOT NULL DEFAULT 1.96 CHECK(wilson_z>0),winner_threshold_pp numeric(5,2) NOT NULL DEFAULT .5 CHECK(winner_threshold_pp>=0),winner_variant_id uuid,conclusion text,created_by uuid REFERENCES users(id),daily_impressions integer CHECK(daily_impressions>0),meta jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE ab_variants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),test_id uuid NOT NULL REFERENCES ab_tests(id) ON DELETE CASCADE,label varchar(64) NOT NULL,image_path text,image_url text,wb_media_id varchar(128),upload_status ab_upload_status NOT NULL DEFAULT 'pending',sort_order integer NOT NULL DEFAULT 0,created_at timestamptz DEFAULT now(),UNIQUE(test_id,label),UNIQUE(test_id,id));
 CREATE TABLE ab_observations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),test_id uuid NOT NULL REFERENCES ab_tests(id) ON DELETE CASCADE,variant_id uuid NOT NULL,observed_at timestamptz NOT NULL,impressions integer NOT NULL DEFAULT 0 CHECK(impressions>=0),clicks integer NOT NULL DEFAULT 0 CHECK(clicks>=0 AND clicks<=impressions),spend numeric(14,2) NOT NULL DEFAULT 0 CHECK(spend>=0),orders integer NOT NULL DEFAULT 0 CHECK(orders>=0),source varchar(32) NOT NULL DEFAULT 'mock',raw jsonb,created_at timestamptz DEFAULT now(),UNIQUE(test_id,variant_id,observed_at),FOREIGN KEY(test_id,variant_id) REFERENCES ab_variants(test_id,id) ON DELETE CASCADE);
 CREATE INDEX ON ab_tests(product_id); CREATE INDEX ON ab_tests(status); CREATE INDEX ON ab_observations(test_id,observed_at); CREATE INDEX ON ab_variants(test_id);
 CREATE UNIQUE INDEX ab_one_running ON ab_tests(product_id) WHERE status='running';`);
  }
  async down(q: QueryRunner) {
    await q.query(
      'DROP TABLE ab_observations,ab_variants,ab_tests; DROP TYPE ab_upload_status,ab_status,ab_strategy',
    );
  }
}
