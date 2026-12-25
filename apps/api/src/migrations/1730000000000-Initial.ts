import { MigrationInterface, QueryRunner } from 'typeorm';
export class Initial1730000000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
    CREATE TYPE user_role AS ENUM ('admin','user');
    CREATE TYPE access_level AS ENUM ('view','edit');
    CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email varchar(320) UNIQUE NOT NULL CHECK(email=lower(email)), password_hash text NOT NULL, name varchar(255) NOT NULL, role user_role NOT NULL DEFAULT 'user', position varchar(255), is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), token_version integer NOT NULL DEFAULT 0);
    CREATE TABLE modules(code varchar(64) PRIMARY KEY, name varchar(255) NOT NULL, sort_order integer NOT NULL);
    CREATE TABLE user_module_access(user_id uuid REFERENCES users(id) ON DELETE CASCADE, module_code varchar(64) REFERENCES modules(code), level access_level NOT NULL, PRIMARY KEY(user_id,module_code));
    CREATE TABLE audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL, entity_type varchar(64) NOT NULL, entity_id uuid, action varchar(64) NOT NULL, before jsonb, after jsonb, ip varchar(64), created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX ON user_module_access(user_id);
    CREATE INDEX ON audit_log(entity_type,entity_id);
    CREATE INDEX ON audit_log(created_at);
  `);
  }
  async down(q: QueryRunner) {
    await q.query(
      'DROP TABLE audit_log,user_module_access,modules,users; DROP TYPE access_level,user_role',
    );
  }
}
