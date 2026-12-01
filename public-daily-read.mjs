const DIRECTIONS=new Set(['正位','半正位','半逆位','逆位']);
const DRAW_KINDS=new Set(['main','supplement','history_1','history_2']);
const MAX_ROWS=2000;
function json(payload,status){
  return new Response(JSON.stringify(payload),{status,headers:{
    'content-type':'application/json; charset=utf-8',
    'cache-control':'no-store','x-content-type-options':'nosniff'
  }});
}
function normalizeRow(row){
  const recordId=String(row?.record_id??'').trim();
  const recordDate=row?.record_date instanceof Date
    ?row.record_date.toISOString().slice(0,10):String(row?.record_date??'').slice(0,10);
  const drawKind=String(row?.draw_kind??''),runeNumber=Number(row?.rune_number);
  const direction=String(row?.direction??''),recordedPhase=String(row?.recorded_phase??'').slice(0,50);
  const parsedDate=new Date(recordDate+'T00:00:00Z');
  if(!recordId||!Number.isFinite(parsedDate.getTime())||
    parsedDate.toISOString().slice(0,10)!==recordDate||!DRAW_KINDS.has(drawKind)||
    !Number.isInteger(runeNumber)||runeNumber<1||runeNumber>66||!DIRECTIONS.has(direction))return null;
  return {record_id:recordId,record_date:recordDate,draw_kind:drawKind,
    rune_number:runeNumber,direction,recorded_phase:recordedPhase};
}
/** Public GET-only projection. SQL identifiers and columns are server-owned. */
export async function handlePublicDailyRead(request,dataPort){
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  if(typeof dataPort?.readDailyRows!=='function')
    return json({error:'LRS daily history is unavailable'},503);
  try{
    const result=await dataPort.readDailyRows();
    if(!Array.isArray(result?.rows)||result.rows.length>MAX_ROWS)
      return json({error:'Invalid LRS daily history response'},502);
    const rows=[];
    for(const source of result.rows){
      const row=normalizeRow(source);
      if(!row)return json({error:'Invalid LRS daily history record'},502);
      rows.push(row);
    }
    return json({rows,dataSource:'silver.lrunes_daily'},200);
  }catch{return json({error:'LRS daily history is temporarily unavailable'},503);}
}
