import { MigrationInterface, QueryRunner } from 'typeorm';
export class CardCompare1730000004000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
 CREATE TYPE cc_status AS ENUM('prepare_a','changes_planned','changes_made','observing','ready_for_b','completed','insufficient');
 CREATE TYPE cc_competitor_kind AS ENUM('direct','indirect');
 CREATE TYPE cc_file_kind AS ENUM('wb_compare','manual','other');
 CREATE TYPE cc_parse_status AS ENUM('pending','parsed','partial','failed','manual');
 CREATE TYPE cc_side AS ENUM('a','b');
 CREATE TABLE card_compare_cases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name varchar(255) NOT NULL,product_id uuid REFERENCES products(id) ON DELETE SET NULL,nm_id varchar(32),vendor_code varchar(255),legal_entity varchar(255),goal text,point_a jsonb,point_b jsonb,changes text,change_date date,period_a_from date,period_a_to date,period_b_from date,period_b_to date,conclusion text,next_step text,status cc_status NOT NULL DEFAULT 'prepare_a',created_by uuid REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE card_compare_competitors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES card_compare_cases(id) ON DELETE CASCADE,nm_id varchar(32) NOT NULL,name varchar(500),brand varchar(255),url text,kind cc_competitor_kind NOT NULL DEFAULT 'direct',is_excluded boolean NOT NULL DEFAULT false,exclude_reason text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(case_id,nm_id));
 CREATE TABLE card_compare_files(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES card_compare_cases(id) ON DELETE CASCADE,original_name varchar(500) NOT NULL,stored_path text NOT NULL,mime varchar(128),size_bytes int,content_hash varchar(64),kind cc_file_kind NOT NULL DEFAULT 'wb_compare',period_from date,period_to date,parsed_status cc_parse_status NOT NULL DEFAULT 'pending',parsed_meta jsonb,error text,uploaded_by uuid,uploaded_at timestamptz NOT NULL DEFAULT now(),UNIQUE(case_id,content_hash));
 CREATE TABLE card_compare_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES card_compare_cases(id) ON DELETE CASCADE,file_id uuid REFERENCES card_compare_files(id) ON DELETE SET NULL,side cc_side NOT NULL,nm_id varchar(32) NOT NULL,position int,price numeric(14,2),rating numeric(4,2),reviews int,orders int,shows int,clicks int,ctr numeric(6,2),add_to_cart int,cart_conversion numeric(6,2),buyout int,delivery_days int,raw jsonb,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(case_id,side,nm_id,file_id));
 CREATE INDEX ON card_compare_cases(product_id); CREATE INDEX ON card_compare_cases(status); CREATE INDEX ON card_compare_competitors(case_id); CREATE INDEX ON card_compare_files(case_id); CREATE INDEX ON card_compare_files(content_hash); CREATE INDEX ON card_compare_items(case_id,side,nm_id);
 `);
  }
  async down(q: QueryRunner) {
    await q.query(
      'DROP TABLE card_compare_items,card_compare_files,card_compare_competitors,card_compare_cases; DROP TYPE cc_side,cc_parse_status,cc_file_kind,cc_competitor_kind,cc_status',
    );
  }
}
