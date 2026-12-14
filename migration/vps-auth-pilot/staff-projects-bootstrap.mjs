// One-time, offline migration utility. No network, credentials, grants, or live API.
const idPattern = /^[A-Za-z0-9_-]{1,120}$/;
const allowedStatuses = new Set(['planejamento','agendado','em_andamento','aprovacao','concluido','cancelado']);
const validId = id => typeof id === 'string' && idPattern.test(id);
const fail = reason => { throw Error(reason); };

export function projectSnapshot({companies, projects, expectedProjectCount}) {
  if (!Array.isArray(companies) || !companies.length || !Array.isArray(projects) ||
      !Number.isSafeInteger(expectedProjectCount) || projects.length !== expectedProjectCount)
    fail('snapshot_count_mismatch');
  const companyIds = new Set(), projectIds = new Set();
  for (const row of companies) {
    if (!validId(row?.id) || companyIds.has(row.id)) fail('invalid_company_snapshot');
    companyIds.add(row.id);
  }
  return projects.map(row => {
    if (!validId(row?.id) || projectIds.has(row.id)) fail('invalid_project_id');
    projectIds.add(row.id);
    if (!validId(row.empresa_id) || !companyIds.has(row.empresa_id)) fail('unresolved_company');
    const title = typeof row.nome_projeto === 'string' ? row.nome_projeto.trim() : '';
    if (!title || [...title].length > 200 || title.includes('\0')) fail('invalid_project_title');
    if (!allowedStatuses.has(row.status)) fail('invalid_project_status');
    if (![true, false, 'true', 'false'].includes(row.arquivado)) fail('invalid_archive_flag');
    return {company_id:row.empresa_id, project_id:row.id, title, status:row.status,
      archived:row.arquivado === true || row.arquivado === 'true'};
  });
}

const recordType = 'AS x(company_id text, project_id text, title text, status text, archived boolean)';

export async function bootstrapStaffProjectSnapshot({db, snapshot}) {
  // Caller must supply one dedicated, privileged migration connection, not a pool.
  const desired = projectSnapshot(snapshot);
  const payload = JSON.stringify(desired);
  await db.query('BEGIN');
  try {
    await db.query("SET LOCAL lock_timeout = '5s'");
    await db.query('LOCK TABLE nextos_read_model.project IN SHARE ROW EXCLUSIVE MODE');
    const count = (await db.query('SELECT count(*)::int AS n FROM nextos_read_model.project')).rows[0].n;
    if (count === 0 && desired.length > 0) {
      await db.query(`INSERT INTO nextos_read_model.project(company_id,project_id,title,status,archived)
        SELECT company_id,project_id,title,status,archived FROM jsonb_to_recordset($1::jsonb) ${recordType}`, [payload]);
    }
    const {rows:[check]} = await db.query(`WITH source AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) ${recordType}
    ), differences AS (
      (SELECT * FROM source EXCEPT ALL SELECT * FROM nextos_read_model.project)
      UNION ALL
      (SELECT * FROM nextos_read_model.project EXCEPT ALL SELECT * FROM source)
    )
    SELECT NOT EXISTS(SELECT 1 FROM differences) AS matches`, [payload]);
    if (check?.matches !== true) fail('target_snapshot_conflict');
    await db.query('COMMIT');
    return {projects: desired.length, archived:desired.filter(row => row.archived).length,
      inserted: count === 0 ? desired.length : 0};
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    // Do not propagate DB errors with values, row details, or connection information.
    if (err?.message === 'target_snapshot_conflict') throw err;
    fail('project_snapshot_write_failed');
  }
}
