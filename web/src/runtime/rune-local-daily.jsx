import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import DailyRuneCalendar from '../runes/DailyRuneCalendar.jsx';
import {ScopeLink} from './rune-navigation.jsx';
import {runeImage} from '../../../modules/lrs/rune/rune-directory.mjs';
import {
  listLocalDailyRunes,addLocalDailyRune,updateLocalDailyRune,deleteLocalDailyRune,
  exportLocalRuneBackup,importLocalRuneBackup,RUNE_BACKUP_MAX_BYTES
} from '../../../modules/lrs/card/daily/local-records.mjs';
import {dailyRecordSlots,availableDailyRuneKind} from '../../../modules/lrs/card/daily/record-slots.mjs';
import {normalizeDailyDraws,summarizeDailyDraws,rankDailyDraws,
  pageDailyRanking,dailyTrend,DAILY_DIRECTIONS} from '../../../modules/lrs/card/daily/analytics.mjs';
import {realMoonPhase} from '../../../modules/lrs/card/daily/real-moon-phase.mjs';
import {runeDailyRecordsUrl} from './rune-public-url.mjs';

// Daily history is read from the fixed LRS Worker projection; local edits and
// backups remain device-only IndexedDB operations.
const MIN_MONTH=2026*12+7;
const DRAW_KINDS=Object.freeze([['main','主抽'],['supplement','補抽']]);
const DRAW_KIND_ORDER=Object.freeze({main:0,supplement:1,history_1:2,history_2:3});
const ROTATION=Object.freeze({'正位':'rune-rotate-0','半正位':'rune-rotate-90',
  '半逆位':'rune-rotate-n90','逆位':'rune-rotate-180'});
const todayInTaipei=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
const monthOf=date=>{
  const [year,month]=String(date).slice(0,7).split('-').map(Number);
  return year*12+month-1;
};
const monthParts=value=>({year:Math.floor(value/12),month:value%12+1});
const entryKey=row=>[String(row.record_date).slice(0,10),String(row.draw_kind),String(row.source||'local'),String(row.record_id||'')].join('|');
const localLabel=row=>'第 '+Number(row.rune_number)+' 符';
const phaseOn=date=>realMoonPhase(new Date(date+'T12:00:00+08:00'));
const newForm=()=>({record_date:todayInTaipei(),draw_kind:'main',
  rune_number:'1',direction:'正位'});

async function listRemoteDailyRunes(signal){
  const endpoint=runeDailyRecordsUrl();
  if(!endpoint)return {available:false,rows:[]};
  const response=await fetch(endpoint,{method:'GET',credentials:'omit',cache:'no-store',
    redirect:'error',headers:{accept:'application/json'},signal});
  const payload=await response.json().catch(()=>null);
  if(!response.ok||!Array.isArray(payload?.rows))
    throw new Error(payload?.error||'HTTP '+response.status);
  return {available:true,rows:payload.rows.map(row=>({
    ...row,record_date:String(row.record_date||'').slice(0,10),source:'database'
  }))};
}
function mergeDailyRows(remoteRows,localRows){
  const merged=[],seen=new Set();
  const identity=row=>[String(row.record_date||'').slice(0,10),String(row.draw_kind||''),
    String(row.rune_number??''),String(row.direction||'')].join('|');
  for(const row of remoteRows||[]){
    const normalized={...row,source:'database'},key=identity(normalized);
    if(!seen.has(key)){seen.add(key);merged.push(normalized);}
  }
  for(const row of localRows||[]){
    const normalized={...row,source:'local'},key=identity(normalized);
    if(!seen.has(key)){seen.add(key);merged.push(normalized);}
  }
  return merged.sort((a,b)=>String(a.record_date).localeCompare(String(b.record_date))||
    (DRAW_KIND_ORDER[a.draw_kind]??99)-(DRAW_KIND_ORDER[b.draw_kind]??99)||
    String(a.source).localeCompare(String(b.source)));
}
function useDeviceDaily(){
  const [rows,setRows]=useState([]);
  const [loading,setLoading]=useState(true);
  const [localError,setLocalError]=useState('');
  const [remoteError,setRemoteError]=useState('');
  const [remoteAvailable,setRemoteAvailable]=useState(false);
  const request=useRef(0),controller=useRef(null),hasLoaded=useRef(false);
  const reload=useCallback(async()=>{
    const generation=++request.current;
    controller.current?.abort();
    const nextController=new AbortController();controller.current=nextController;
    if(!hasLoaded.current)setLoading(true);
    setLocalError('');setRemoteError('');
    const [localResult,remoteResult]=await Promise.allSettled([
      listLocalDailyRunes(),listRemoteDailyRunes(nextController.signal)
    ]);
    if(request.current!==generation)return;
    const localRows=localResult.status==='fulfilled'?localResult.value:[];
    const remote=remoteResult.status==='fulfilled'?remoteResult.value:{available:false,rows:[]};
    setRows(mergeDailyRows(remote.rows,localRows));
    setRemoteAvailable(Boolean(remote.available));
    setLocalError(localResult.status==='rejected'
      ?String(localResult.reason?.message||localResult.reason||'本機紀錄無法讀取。'):'');
    setRemoteError(remoteResult.status==='rejected'
      ?String(remoteResult.reason?.message||remoteResult.reason||'資料庫紀錄無法讀取。'):'');
    hasLoaded.current=true;setLoading(false);
  },[]);
  useEffect(()=>{
    void reload();
    const onChanged=()=>void reload();
    const onVisible=()=>{if(document.visibilityState==='visible')void reload();};
    window.addEventListener('loc-rune-local-changed',onChanged);
    document.addEventListener('visibilitychange',onVisible);
    return()=>{
      request.current++;controller.current?.abort();
      window.removeEventListener('loc-rune-local-changed',onChanged);
      document.removeEventListener('visibilitychange',onVisible);
    };
  },[reload]);
  return {rows,loading,localError,remoteError,remoteAvailable,reload};
}
function DailyLinks(){
  return <nav className="runes-home-nav lrs-daily-links" aria-label="每日符文頁面">
    <ScopeLink className="loc-button" href="/">回符文首頁</ScopeLink>
    <ScopeLink className="loc-button" href="/card/daily/">每日符文抽牌</ScopeLink>
    <ScopeLink className="loc-button" href="/card/daily/reading/">每日抽牌解析</ScopeLink>
    <ScopeLink className="loc-button" href="/card/daily/log/">每日紀錄</ScopeLink>
    <ScopeLink className="loc-button" href="/card/daily/trend/">每日紀錄趨勢</ScopeLink>
  </nav>;
}

function LocalDailyLog({rows}){
  const [monthValue,setMonthValue]=useState(()=>Math.max(MIN_MONTH,monthOf(todayInTaipei())));
  const [selectedDate,setSelectedDate]=useState(todayInTaipei);
  const [form,setForm]=useState(newForm);
  const [editing,setEditing]=useState(null);
  const [editForm,setEditForm]=useState(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const earliestMonth=rows.reduce((earliest,row)=>Math.min(earliest,monthOf(row.record_date)),MIN_MONTH);
  const initialSelection=useRef(false);
  useEffect(()=>{
    if(initialSelection.current||!rows.length)return;
    const latest=rows.reduce((value,row)=>{
      const date=String(row.record_date||'').slice(0,10);
      return date>value?date:value;
    },'');
    if(!latest)return;
    initialSelection.current=true;
    setSelectedDate(latest);setMonthValue(Math.max(MIN_MONTH,monthOf(latest)));
  },[rows]);
  const {year,month}=monthParts(monthValue);
  const currentMonth=String(year)+'-'+String(month).padStart(2,'0');
  const visible=useMemo(()=>rows.filter(row=>String(row.record_date).slice(0,7)===currentMonth),[rows,currentMonth]);
  const selectedRows=useMemo(()=>visible.filter(row=>String(row.record_date).slice(0,10)===selectedDate),[visible,selectedDate]);
  const slots=dailyRecordSlots(rows,form.record_date);
  const occupied=slots[form.draw_kind];
  const moveMonth=offset=>{
    const next=Math.max(earliestMonth,monthValue+offset);
    const {year:nextYear,month:nextMonth}=monthParts(next);
    setMonthValue(next);
    setSelectedDate(String(nextYear)+'-'+String(nextMonth).padStart(2,'0')+'-01');
    setEditing(null);
  };
  async function mutate(action,message){
    setBusy(true);setNotice('');
    try{
      await action();
      window.dispatchEvent(new CustomEvent('loc-rune-local-changed'));
      setNotice(message);
      setEditing(null);setEditForm(null);
      return true;
    }catch(reason){setNotice('操作失敗：'+String(reason?.message||reason));return false;}
    finally{setBusy(false);}
  }
  async function add(event){
    event.preventDefault();
    if(occupied){setNotice('該日期與類別已有紀錄，不會覆寫。');return;}
    const added=await mutate(async()=>{
      const result=await addLocalDailyRune({
        record_date:form.record_date,draw_kind:form.draw_kind,
        rune_number:Number(form.rune_number),direction:form.direction,recorded_phase:''
      });
      if(result.newCount!==1)throw new Error('該日期與類別已有紀錄，不會覆寫。');
    },'本機紀錄已新增；資料庫歷史紀錄維持唯讀。');
    if(!added)return;
    const date=form.record_date;
    if(/^\d{4}-\d{2}-\d{2}$/.test(date)){
      setSelectedDate(date);
      setMonthValue(Math.max(MIN_MONTH,monthOf(date)));
      setForm(current=>({...current,
        draw_kind:availableDailyRuneKind([...rows,{record_date:date,draw_kind:current.draw_kind}],date,'main')
      }));
    }
  }
  async function saveEdit(event){
    event.preventDefault();
    if(!editForm)return;
    await mutate(()=>updateLocalDailyRune(editForm),'本機紀錄已更新。');
  }
  async function remove(row){
    if(!window.confirm('確定刪除此裝置的 '+row.record_date+' '+row.draw_kind+' 紀錄？'))return;
    await mutate(()=>deleteLocalDailyRune({
      recordDate:row.record_date,drawKind:row.draw_kind
    }),'本機紀錄已刪除。');
  }
  async function exportBackup(){
    setBusy(true);setNotice('');
    try{
      const backup=await exportLocalRuneBackup();
      const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
      const link=document.createElement('a');
      link.href=url;link.download='lunarunes-records-'+todayInTaipei()+'.json';
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setNotice('已匯出 '+(backup.daily.length+backup.draws.length)+' 筆本機紀錄。');
    }catch(reason){setNotice('匯出失敗：'+String(reason?.message||reason));}
    finally{setBusy(false);}
  }
  async function importBackup(event){
    const file=event.target.files?.[0];event.target.value='';
    if(!file)return;
    setBusy(true);setNotice('');
    try{
      if(file.size>RUNE_BACKUP_MAX_BYTES)throw new Error('備份檔案超過 32 MB。');
      const result=await importLocalRuneBackup(JSON.parse(await file.text()));
      window.dispatchEvent(new CustomEvent('loc-rune-local-changed'));
      setNotice('匯入 '+result.added+' 筆；相同 '+result.unchanged+' 筆；衝突 '+result.conflicts+' 筆（未覆寫）。');
    }catch(reason){setNotice('匯入失敗：'+String(reason?.message||reason));}
    finally{setBusy(false);}
  }
  const chooseForm=setter=>event=>setter(current=>({...current,[event.target.name]:event.target.value}));
  return <>
    <section className="loc-card">
      <h2>符文紀錄匯入與匯出</h2>
      <div className="lrs-local-daily-actions">
        <button className="loc-button" type="button" disabled={busy} onClick={()=>void exportBackup()}>匯出本機抽牌及每日紀錄</button>
        <label>匯入 LRS 備份<input type="file" accept=".json,application/json" disabled={busy} onChange={importBackup}/></label>
      </div>
      <p className="scope-status">備份只包含本機 IndexedDB；資料庫歷史紀錄唯讀，不會混入本機備份。</p>
      {notice?<p role="status" className="scope-status">{notice}</p>:null}
    </section>
    <DailyRuneCalendar year={year} month={month} rows={visible}
      selectedDate={selectedDate} canPrevious={monthValue>earliestMonth}
      onPrevious={()=>moveMonth(-1)} onNext={()=>moveMonth(1)}
      onSelectDate={date=>{setSelectedDate(date);setEditing(null);}}/>
    <section className="loc-card" aria-live="polite">
      <h2>{selectedDate.replaceAll('-','/')} 的每日紀錄</h2>
      {!selectedRows.length?<p className="scope-status">此日期尚無每日紀錄。</p>:null}
      <div className="lrs-local-daily-records">
        {selectedRows.map(row=>{
          const normalized=normalizeDailyDraws([row],phaseOn)[0];
          const isDatabase=row.source==='database';
          const isEditing=!isDatabase&&editing===entryKey(row);
          const kindLabel=row.draw_kind==='main'?'主抽':row.draw_kind==='supplement'?'補抽':
            row.draw_kind==='history_1'?'歷史紀錄 1':'歷史紀錄 2';
          return <article className="lrs-local-daily-record" data-record-source={isDatabase?'database':'local'} key={entryKey(row)}>
            <img className={'loc-rune-card-image '+(ROTATION[row.direction]||'rune-rotate-0')}
              src={runeImage(row)} alt={'第 '+row.rune_number+' 符卡面'} loading="lazy" decoding="async"/>
            <div className="lrs-local-daily-record-copy">
              <p className="loc-eyebrow">{isDatabase?'資料庫紀錄 · 唯讀':kindLabel}</p>
              <h3>{localLabel(row)} · {row.direction}</h3>
              <p>月相：{normalized?.phase||'未知'}{normalized?.phase_inferred?'（依日期計算）':''}</p>
              {isDatabase?<p className="lrs-local-daily-source">來源：silver.lrunes_daily · 唯讀</p>:null}
              {isDatabase?<p className="lrs-local-daily-source">本機編輯不會改動資料庫紀錄。</p>:null}
              {!isDatabase&&!isEditing?<div className="lrs-local-daily-actions">
                <button className="loc-button" type="button" disabled={busy}
                  onClick={()=>{setEditing(entryKey(row));setEditForm({
                    recordDate:row.record_date,drawKind:row.draw_kind,
                    runeNumber:String(row.rune_number),direction:row.direction
                  });}}>編輯</button>
                <button className="loc-button scope-danger-button" type="button"
                  disabled={busy} onClick={()=>void remove(row)}>刪除</button>
              </div>:null}
              {!isDatabase&&isEditing?<form className="scope-stat-controls" onSubmit={saveEdit}>
                <label><span>符文編號</span><input className="scope-input" type="number"
                  min="1" max="66" required value={editForm?.runeNumber||''}
                  onChange={event=>setEditForm(value=>({...value,runeNumber:event.target.value}))}/></label>
                <label><span>方向位</span><select className="scope-select" value={editForm?.direction||'正位'}
                  onChange={event=>setEditForm(value=>({...value,direction:event.target.value}))}>
                  {DAILY_DIRECTIONS.map(value=><option key={value} value={value}>{value}</option>)}
                </select></label>
                <button className="loc-button" type="submit" disabled={busy}>儲存</button>
                <button className="loc-button" type="button" disabled={busy}
                  onClick={()=>{setEditing(null);setEditForm(null);}}>取消</button>
              </form>:null}
            </div>
          </article>;
        })}
      </div>
    </section>
    <section className="loc-card">
      <h2>手動新增本機紀錄</h2>
      <p className="scope-status">一日最多一筆本機主抽、一筆本機補抽；資料庫歷史紀錄唯讀保留。</p>
      <form className="scope-stat-controls" onSubmit={add}>
        <label><span>日期</span><input className="scope-input" type="date" name="record_date"
          min="2026-08-01" required value={form.record_date} onChange={chooseForm(setForm)}/></label>
        <label><span>類別</span><select className="scope-select" name="draw_kind"
          value={form.draw_kind} onChange={chooseForm(setForm)}>
          {DRAW_KINDS.map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
        <label><span>符文編號</span><input className="scope-input" type="number"
          name="rune_number" value={form.rune_number} onChange={chooseForm(setForm)}
          min="1" max="66" required/></label>
        <label><span>方向位</span><select className="scope-select" name="direction"
          value={form.direction} onChange={chooseForm(setForm)}>
          {DAILY_DIRECTIONS.map(direction=><option key={direction} value={direction}>{direction}</option>)}
        </select></label>
        <button className="loc-button" type="submit" disabled={busy||occupied}>
          {occupied?'該類別已有紀錄':'新增本機紀錄'}</button>
      </form>
    </section>
  </>;
}

function LocalDailyTrend({rows}){
  const [range,setRange]=useState('year');
  const [bucket,setBucket]=useState('month');
  const [mode,setMode]=useState('rune');
  const [page,setPage]=useState(1);
  const normalized=useMemo(()=>normalizeDailyDraws(rows,phaseOn),[rows]);
  const periodRows=useMemo(()=>{
    if(range==='all')return normalized;
    const cutoff=new Date(todayInTaipei()+'T00:00:00Z');
    cutoff.setUTCFullYear(cutoff.getUTCFullYear()-1);
    const start=cutoff.toISOString().slice(0,10);
    return normalized.filter(row=>row.record_date>=start);
  },[normalized,range]);
  const summary=useMemo(()=>summarizeDailyDraws(periodRows),[periodRows]);
  const trend=useMemo(()=>dailyTrend(periodRows,bucket),[periodRows,bucket]);
  const ranked=useMemo(()=>rankDailyDraws(periodRows,mode),[periodRows,mode]);
  const paginated=pageDailyRanking(ranked,page);
  const max=Math.max(1,...trend.map(point=>point.total));
  return <section className="loc-card">
    <h2>每日符文紀錄統計</h2>
    <div className="scope-stat-controls">
      <label><span>統計範圍</span><select className="scope-select" value={range}
        onChange={event=>{setRange(event.target.value);setPage(1);}}>
        <option value="year">最近一年</option><option value="all">全部紀錄</option>
      </select></label>
      <label><span>趨勢週期</span><select className="scope-select" value={bucket}
        onChange={event=>setBucket(event.target.value)}>
        <option value="week">每週</option><option value="month">每月</option>
      </select></label>
      <label><span>排名方式</span><select className="scope-select" value={mode}
        onChange={event=>{setMode(event.target.value);setPage(1);}}>
        <option value="rune">符文出現次數</option><option value="direction">方向位</option>
      </select></label>
    </div>
    <p className="scope-status">{summary.dayCount} 日 · {summary.recordCount} 筆（資料庫 {periodRows.filter(row=>row.source==='database').length} · 本機 {periodRows.filter(row=>row.source!=='database').length}）</p>
    {!summary.recordCount?<p className="scope-status">目前選取範圍沒有可統計的每日紀錄。</p>:<>
      <div className="lrs-local-trend" role="img" aria-label="每週或每月實際抽牌紀錄次數">
        {trend.map(point=><div className="lrs-local-trend-row" key={point.period}>
          <span>{point.period}</span>
          <span className="lrs-local-trend-track">
            <span className="lrs-local-trend-fill"
              style={{width:(point.total/max*100).toFixed(2)+'%'}}/>
          </span>
          <strong>{point.total}</strong>
        </div>)}
      </div>
      <h3>{mode==='direction'?'方向位':'符文'}排名</h3>
      <div className="scope-ranking">
        {paginated.rows.map((item,index)=><div key={item.key}>
          <strong>{(paginated.currentPage-1)*paginated.pageSize+index+1}. {mode==='rune'?'第 '+item.rune_number+' 符':item.label}</strong>
          <span>{item.count} 次 · {item.ratio.toFixed(1)}%</span>
        </div>)}
      </div>
      {paginated.totalPages>1?<nav className="lrs-local-daily-actions" aria-label="本機紀錄排名分頁">
        <button type="button" className="loc-button" disabled={paginated.currentPage===1}
          onClick={()=>setPage(value=>Math.max(1,value-1))}>上一頁</button>
        <span>第 {paginated.currentPage}／{paginated.totalPages} 頁</span>
        <button type="button" className="loc-button" disabled={paginated.currentPage===paginated.totalPages}
          onClick={()=>setPage(value=>Math.min(paginated.totalPages,value+1))}>下一頁</button>
      </nav>:null}
    </>}
  </section>;
}

export default function RuneLocalDailyPage({view='log'}){
  const {rows,loading,localError,remoteError,remoteAvailable}=useDeviceDaily();
  const isTrend=view==='trend';
  return <main className="loc-next-main">
    <div className="loc-view lrs-local-daily-page daily-rune-log-view">
      <DailyLinks/>
      <header className="loc-hero loc-hero-feature">
        <p className="loc-eyebrow">LunaRunes · Daily Records</p>
        <h1>{isTrend?'每日符文 · 紀錄趨勢':'每日符文 · 每日紀錄'}</h1>
        <p>資料庫歷史紀錄以唯讀方式載入；本機 IndexedDB 仍可新增、修改、刪除與備份。兩種來源分開保留，本機操作不會改寫資料庫。</p>
      </header>
      {loading?<p className="scope-status" role="status">讀取資料庫與本機每日符文紀錄…</p>:null}
      {localError?<p className="scope-status scope-error" role="alert">本機紀錄讀取失敗：{localError}</p>:null}
      {remoteError?<p className="scope-status scope-error" role="status">資料庫歷史紀錄暫時無法讀取；本機紀錄仍可使用。{remoteError}</p>:null}
      {!loading&&!remoteAvailable&&!remoteError?<p className="scope-status">目前未連線資料庫歷史紀錄；以下仍顯示本機資料。</p>:null}
      {!loading?(isTrend?<LocalDailyTrend rows={rows}/>:<LocalDailyLog rows={rows}/>):null}
    </div>
  </main>;
}
