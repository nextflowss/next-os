const ids=['companyId','cycleId','actorId','profileId'];
export const cycleReleaseDatabase='nextos_migration_p0_20261216';
export const cycleReleaseOrigin='https://www.nextflowss.com';
export function validCycleReleaseScope(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===ids.length&&
  ids.every(k=>Object.hasOwn(value,k)&&typeof value[k]==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(value[k]));
}
export const cycleReleaseRoleCheck=`
SELECT current_database() AS database,
 current_user='nextos_app_operational'
 AND to_regprocedure('nextos_cycle_release.lock_scope(text,text,text)') IS NOT NULL
 AND EXISTS(SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
   WHERE p.oid=to_regprocedure('nextos_cycle_release.lock_scope(text,text,text)')
   AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')='167981106701dc0649a91c518580e72f303116e378beef805031ceda9f0b2b17'
   AND p.prosecdef AND p.provolatile='v' AND 'search_path=pg_catalog, pg_temp'=ANY(p.proconfig)
   AND r.rolname='nextos_cycle_release_owner' AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit)
   AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid))
 AND has_function_privilege(current_user,'nextos_cycle_release.lock_scope(text,text,text)','EXECUTE')
 AND NOT has_any_column_privilege(current_user,'nextos_native.cycle_reconciliation_gate','SELECT,INSERT,UPDATE')
 AND NOT has_table_privilege(current_user,'nextos_native.cycle_reconciliation_gate','DELETE,TRUNCATE')
 AND NOT has_any_column_privilege(current_user,'nextos_native.cycle_reconciliation_receipt','UPDATE')
 AND NOT has_table_privilege(current_user,'nextos_native.cycle_reconciliation_receipt','DELETE,TRUNCATE')
 AS allowed`;
