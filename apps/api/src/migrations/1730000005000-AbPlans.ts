import { MigrationInterface, QueryRunner } from 'typeorm';
export class AbPlans1730000005000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE ab_plans (
      test_id uuid PRIMARY KEY REFERENCES ab_tests(id) ON DELETE CASCADE,
      product_id uuid NOT NULL REFERENCES products(id),
      status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','running','paused','restoring','needs_review','completed','stopped','insufficient')),
      config jsonb NOT NULL, state jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now());
      CREATE UNIQUE INDEX ab_plan_reserved ON ab_plans(product_id) WHERE status IN ('scheduled','running','paused','restoring','needs_review');
      CREATE TABLE ab_events(id bigserial PRIMARY KEY,test_id uuid NOT NULL REFERENCES ab_tests(id) ON DELETE CASCADE, at timestamptz NOT NULL DEFAULT now(),kind varchar(64) NOT NULL,message text NOT NULL);
      CREATE INDEX ON ab_events(test_id,at);
      CREATE TABLE wb_request_gates(key text PRIMARY KEY,next_at timestamptz NOT NULL);`);
  }
  async down(q: QueryRunner) {
    if (
      (
        await q.query(
          "SELECT 1 FROM ab_plans WHERE status IN ('scheduled','running','paused','restoring','needs_review') LIMIT 1",
        )
      ).length
    )
      throw new Error('Сначала остановите тесты и дождитесь возврата обложек');
    await q.query('DROP TABLE ab_events,ab_plans,wb_request_gates');
  }
}
