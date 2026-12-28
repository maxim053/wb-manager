import { MigrationInterface, QueryRunner } from 'typeorm';
import { fullstatsCooldownMs } from '../env';
export class SyncCooldown1730000006000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`DROP INDEX sync_one_running;
      ALTER TABLE sync_runs ALTER COLUMN status DROP DEFAULT;
      ALTER TABLE sync_runs ALTER COLUMN status TYPE text USING status::text;
      ALTER TABLE sync_runs ALTER COLUMN status SET DEFAULT 'running';
      ALTER TABLE sync_runs ADD CONSTRAINT sync_status_valid CHECK(status IN ('running','success','failed','skipped','deferred','interrupted'));
      CREATE UNIQUE INDEX sync_one_running ON sync_runs(entity) WHERE status='running';
      ALTER TABLE sync_runs ADD COLUMN reason text, ADD COLUMN next_allowed_at timestamptz;
      CREATE TABLE wb_fullstats_state(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),last_success_at timestamptz,retry_after_at timestamptz);
      INSERT INTO wb_fullstats_state(singleton,last_success_at) SELECT true,max(COALESCE(finished_at,started_at)) FROM sync_runs WHERE entity='fullstats' AND status='success' AND meta->>'requested'='true' AND COALESCE(meta->>'mock','false')='false';
      UPDATE sync_runs SET status='interrupted',reason='process_restart',meta=COALESCE(meta,'{}'::jsonb)||jsonb_build_object('previous_error',error),error=NULL WHERE status='failed' AND error='Процесс завершился до окончания синхронизации';`);
    await q.query(
      `UPDATE sync_runs r SET status='deferred',reason='rate_limit',error=NULL,
      next_allowed_at=(SELECT max(COALESCE(s.finished_at,s.started_at)) FROM sync_runs s WHERE s.entity='fullstats' AND s.status='success' AND s.started_at<=r.started_at)+$1*interval '1 millisecond'
      WHERE r.entity='fullstats' AND r.status='failed' AND r.error IN ('Выдерживается лимит fullstats WB','Ожидается следующий разрешённый запрос WB')`,
      [fullstatsCooldownMs()],
    );
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TABLE wb_fullstats_state;
      DROP INDEX sync_one_running;
      ALTER TABLE sync_runs DROP CONSTRAINT sync_status_valid;
      UPDATE sync_runs SET status='failed',error=COALESCE(error,CASE WHEN reason='rate_limit' THEN 'Выдерживается лимит fullstats WB' WHEN status='interrupted' THEN 'Процесс завершился до окончания синхронизации' ELSE reason END,'Запуск был пропущен') WHERE status IN ('skipped','deferred','interrupted');
      ALTER TABLE sync_runs ALTER COLUMN status DROP DEFAULT;
      ALTER TABLE sync_runs ALTER COLUMN status TYPE sync_status USING status::sync_status;
      ALTER TABLE sync_runs ALTER COLUMN status SET DEFAULT 'running';
      CREATE UNIQUE INDEX sync_one_running ON sync_runs(entity) WHERE status='running';
      ALTER TABLE sync_runs DROP COLUMN reason,DROP COLUMN next_allowed_at;`);
  }
}
