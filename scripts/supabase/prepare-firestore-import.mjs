// Convert trusted Firestore REST document records (one JSON object per line) into a private,
// idempotent staging transaction. Run once the original project or an authentic export is available.
// No cloud credentials are accepted. The output contains private data and belongs outside the repository.
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finished } from 'node:stream/promises';
import { once } from 'node:events';


const [input, output] = process.argv.slice(2);
if (!input || !output || process.argv.length !== 4) throw Error('Usage: node prepare-firestore-import.mjs documents.ndjson /private/path/import.sql');
const root = fileURLToPath(new URL('../../',import.meta.url));
const dir = await realpath(dirname(resolve(output)));
const inside = relative(root,dir);
if (!inside || (!inside.startsWith('..' + '/') && inside !== '..' && !isAbsolute(inside))) throw Error('Choose an output directory outside the website checkout');
const prefix='projects/gen-lang-client-0141234491/databases/ai-studio-remixtaithaiapp-75e1f35e-2cc5-45a8-8a42-e4a81ea8cffb/documents/';
const stamp=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;
if (!(await stat(input)).isFile()) throw Error('Input must be a regular file');
const temp=await mkdtemp(join(dir,'.taithai-import-'));
const working=join(temp,'transaction.sql');
const out=createWriteStream(working,{flags:'wx',mode:0o600});
const completion=finished(out);
completion.catch(()=>{});
const write=async s=>{if(!out.write(s)) await once(out,'drain');};
const lit = v => "'" + v.replaceAll("'","''") + "'";
const supported = new Set(['linktreeNames','linktreeAccounts','linktreeProfiles','publicProfiles','usernames','healthcarePublicImages','siteReports','siteAdminAudit','siteEvents','siteConfig','meemonSessions','meemonClock','meemonTeam','meemonPayroll','meemonMembership','meemonSettingsAudit','meemonAttendanceAudit']);
let count=0;
try {
  await write("begin;\nset local standard_conforming_strings = on;\ncreate temporary table incoming_docs (like taithai_private.firebase_documents including constraints) on commit drop;\n");
  for await (const line of createInterface({input:createReadStream(input),crlfDelay:Infinity})) {
    if (!line.trim()) continue;
    let row;
    try {row=JSON.parse(line);} catch {throw Error('Invalid JSON in document '+(count+1));}
    if (typeof row.name!=='string' || !row.name.startsWith(prefix) || typeof row.updateTime!=='string' ||
        !stamp.test(row.updateTime) || !row.fields || typeof row.fields!=='object' || Array.isArray(row.fields)) throw Error('Invalid document or wrong source at record '+(count+1));
    const path=row.name.slice(prefix.length);
    const parts=path.split('/');
    if (!path || parts.length%2!==0 || parts.some(p=>!p || p==='.' || p==='..' || /[\x00-\x1f]/.test(p))) throw Error('Invalid path at record '+(count+1));
    // Credentials for the previous environment are intentionally not part of a data migration.

    const movies = parts[0] === 'users' && parts.length === 4 && parts[2] === 'publicMovies';
    if ((!movies && (parts.length !== 2 || !supported.has(parts[0]))) || ['refreshToken','credential','newsQueue'].some(key => key in row.fields)) {
      throw Error('Collection requires a dedicated import at record '+(count+1));
    }
    await write('insert into incoming_docs(path,fields,source_update_time) values ('+
      [path,JSON.stringify(row.fields),row.updateTime].map(lit).join(',')+');\n');
    count++;
  }
  if (!count) throw Error('Empty snapshot');
  await write(`do $$ begin
    if exists(select path from incoming_docs group by path having count(*)>1) then raise exception 'Duplicate document in export'; end if;
    if exists(select 1 from incoming_docs i join taithai_private.firebase_documents d using(path)
      where (d.fields,d.source_update_time) is distinct from (i.fields,i.source_update_time)) then raise exception 'Existing staged snapshot differs'; end if;
  end $$;
  insert into taithai_private.firebase_documents select * from incoming_docs on conflict(path) do nothing;
  commit;
`);
  out.end(); await completion;
  await link(working,resolve(output));
  console.log('Prepared '+count+' private documents. No data has been uploaded.');
} finally {
  out.destroy(); await completion.catch(()=>{}); await rm(temp,{force:true,recursive:true});
}
