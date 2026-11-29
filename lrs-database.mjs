/**
 * Transitional Cloudflare PostgreSQL host implementation of the LRS data port.
 *
 * Connection selection is the Worker's LRS_HYPERDRIVE binding ONLY.
 * Rune and daily table/column projections are fixed in the public read handlers.
 * No client-controlled host, DB URL, SQL or schema.
 * Only fixed LRS Rune and daily-record relations are readable; this performs SELECT, never migration.
 */
import {sql} from 'kysely';
import {dialect,lrsConnectionString} from './lrs-postgres.mjs';

export function lrsPublicSelect(db,query){
  // Defense in depth: never accept an arbitrary schema/table here, even
  // though the HTTP edge already validates them.
  if(query?.schema!=='silver'||
     !['runes','runes_etc','runes_group'].includes(query?.table))
    throw new TypeError('Unsupported LRS table');
  if(!Array.isArray(query.columns)||query.columns.length===0)
    throw new TypeError('LRS columns are required');
  let statement=db.selectFrom('silver.'+query.table).select(query.columns);
  for(const filter of query.filters||[]){
    if(filter.op==='eq')statement=statement.where(filter.column,'=',filter.value);
    else if(filter.op==='in')statement=statement.where(filter.column,'in',filter.value);
    else throw new TypeError('Unsupported LRS operator');
  }
  for(const order of query.orders||[])
    statement=statement.orderBy(order.column,order.ascending?'asc':'desc');
  return statement.limit(query.limit).offset(query.offset);
}

export async function readLrsPublicRows(connectionString,query){
  if(typeof connectionString!=='string'||!/^postgres(?:ql)?:\/\//i.test(connectionString))
    throw Object.assign(new Error('LRS Hyperdrive unavailable'),{code:'DATABASE_NOT_CONFIGURED'});
  // LRS PostgreSQL owns its request-scoped connection lifecycle.
  // This endpoint retains a fixed, validated read-only projection.
  const db=dialect('pg',connectionString);
  try{
    const rows=await lrsPublicSelect(db,query).execute();
    return {rows,dataSource:'lrs-database'};
  }finally{
    await db.destroy();
  }
}

/** Read the existing daily archive through a fixed, read-only projection.
 * The deployed relation remains silver.lrunes_daily; this endpoint never
 * renames it, accepts a client table name, or exposes a write operation.
 */
export async function readLrsDailyRows(connectionString){
  if(typeof connectionString!=='string'||!/^postgres(?:ql)?:\/\//i.test(connectionString))
    throw Object.assign(new Error('LRS Hyperdrive unavailable'),{code:'DATABASE_NOT_CONFIGURED'});
  const db=dialect('pg',connectionString);
  try{
    const rows=await db.transaction().execute(async trx=>{
      await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return trx.selectFrom('silver.lrunes_daily')
        .select(['record_id','record_date','draw_kind','rune_number','direction','recorded_phase'])
        .orderBy('record_date','asc')
        .orderBy('draw_kind','asc')
        .limit(2000)
        .execute();
    });
    return {rows,dataSource:'silver.lrunes_daily'};
  }finally{await db.destroy();}
}

/** Temporary host adapter; replace at the composition root after LAS handover.
 * Neither endpoint handlers nor the game/semantic engine own a SQL connection.
 */
export function createLrsCloudflareDataPort(env){
  function connection(){
    const url=lrsConnectionString(env);
    if(!url)throw Object.assign(new Error('LRS data port unavailable'),{code:'DATABASE_NOT_CONFIGURED'});
    return url;
  }
  return Object.freeze({
    readRuneRows(query){return readLrsPublicRows(connection(),query);},
    readDailyRows(){return readLrsDailyRows(connection());},
    async readMoonwriterChapter(expected){
      const db=dialect('pg',connection());
      try{
        return await db.selectFrom('silver.lrunes_galaxy')
          .select(['uid','title','content'])
          .where('uid','=',expected.uid)
          .where('site','=','vocus')
          .where('list','=',true)
          .where('title','=',expected.title)
          .limit(1).executeTakeFirst();
      }finally{await db.destroy();}
    }
  });
}
