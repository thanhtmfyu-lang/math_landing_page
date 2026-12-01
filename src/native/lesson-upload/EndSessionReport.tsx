import {useEffect,useRef,useState} from 'react';
import type {LessonSession} from './model';
import {historyDate} from './staff-history';
import {classReportText,endSessionCsv,endSessionKey,finishedEndSessions,formatReportWork,prepareEndSessionReport,type AttendanceEvidenceSource,type EndSessionDraft,type EndSessionHistoryLoader} from './end-session-report';
import './end-session-report.css';

export type EndSessionReportProps={
 owner:string;
 sessions:LessonSession[];
 loadHistory:EndSessionHistoryLoader;
 readEvidence:(file:File,source:AttendanceEvidenceSource,signal:AbortSignal)=>Promise<string>;
};
const sourceLabel={van_tay:'Bảng giờ chấm công vân tay',zoom:'Ảnh điểm danh Zoom'};
const sourceHint={
 van_tay:'PDF giờ chấm công hoặc CSV/TXT có ngày, lớp, họ tên và giờ vào. Chỉ dùng bảng xuất từ máy chấm công.',
 zoom:'Ảnh PNG, JPG hoặc WebP hiển thị danh sách người tham gia. Đối chiếu họ tên trong ảnh thuộc đúng ca đã chọn.',
};
const sourceAccept={van_tay:'.pdf,.csv,.tsv,.txt,application/pdf,text/csv,text/plain',zoom:'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'};
type EvidenceState={fileName?:string;text:string;loading?:boolean;error?:string};

function EvidenceInput({source,value,onPick,onEdit}:{source:AttendanceEvidenceSource;value:EvidenceState;onPick:(file:File)=>void;onEdit:(value:string)=>void}){
 const title=sourceLabel[source];
 return <div className="es-evidence">
  <label className="es-picker">
   <strong>{title}</strong>
   <small>{sourceHint[source]}</small>
   <input className="es-file-input" aria-label={title} type="file" accept={sourceAccept[source]} onChange={event=>{
    const file=event.currentTarget.files?.[0];
    if(file)onPick(file);
    event.currentTarget.value='';
   }}/>
   <span className="es-file-button">{value.fileName?'Đổi tệp':'Chọn tệp'}</span>
  </label>
  {value.fileName&&<small className="es-file">{value.fileName}</small>}
  {value.loading&&<p role="status">Đang đọc tệp…</p>}
  {value.error&&<p role="alert" className="es-warning">{value.error}</p>}
  {value.fileName&&!value.loading&&<label>
   <span>{source==='zoom'?'Họ tên đọc từ ảnh, mỗi người một dòng':'Dữ liệu đọc từ bảng giờ chấm công'}</span>
   <textarea aria-label={`Sửa nội dung đọc từ ${title}`} value={value.text} rows={4} onChange={event=>onEdit(event.currentTarget.value)}/>
  </label>}
 </div>;
}

function DraftTable({draft,confirmed,setConfirmed,onCopy,onDownload}:{draft:EndSessionDraft;confirmed:boolean;setConfirmed:(checked:boolean)=>void;onCopy:()=>void;onDownload:()=>void}){
 return <div className="es-result">
  <h3>Bảng tổng hợp lớp {draft.session.class_name}</h3>
  <p>{draft.rows.length} học sinh · Vân tay khớp {draft.matchedFingerprint} · Ảnh Zoom khớp {draft.matchedZoom}</p>
  {draft.flags.length>0&&<details open className="es-review">
   <summary>{draft.flags.length} dòng cần đối soát</summary>
   <ul>
    {draft.flags.map(({source,line,name,reason},index)=><li key={`${source}-${line}-${index}`}>
     {sourceLabel[source]}{line?` · Dòng ${line}`:''}{name?` · ${name}`:''}. {reason}
    </li>)}
   </ul>
  </details>}
  <div role="region" aria-label="Bảng báo cáo học sinh" tabIndex={0} className="es-table-scroll">
   <table className="es-table" role="table">
    <thead><tr><th scope="col">Học sinh</th><th scope="col">Điểm danh</th><th scope="col">BTVN giao trước ca</th><th scope="col">Đề kiểm tra trong ngày</th></tr></thead>
    <tbody role="rowgroup">{draft.rows.map(row=><tr key={row.studentId} role="row">
     <th scope="row" className="es-student" role="rowheader">{row.name}</th>
     <td className="es-attendance" role="cell">
      <span className="es-mobile-label">Điểm danh</span>
      <strong>{row.attendance}</strong>
      {row.sources.length>0&&<small>{row.sources.join(' · ')}</small>}
      {row.timeIn&&<small>Vào {row.timeIn}</small>}
      {row.timeOut&&<small>Ra {row.timeOut}</small>}
     </td>
     <td className="es-work" role="cell"><span className="es-mobile-label">BTVN giao trước ca</span>{formatReportWork(row.homework)}</td>
     <td className="es-work" role="cell"><span className="es-mobile-label">Đề kiểm tra trong ngày</span>{formatReportWork(row.exams)}</td>
    </tr>)}</tbody>
   </table>
  </div>
  <label className="es-check"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.currentTarget.checked)}/>
   <span>Tôi đã đối soát báo cáo. Các mục chưa xác minh vẫn được ghi rõ trong kết quả.</span>
  </label>
  <div className="es-export-actions">
   <button className="es-primary" type="button" disabled={!confirmed} onClick={onCopy}>Sao chép bảng lớp</button>
   <button type="button" disabled={!confirmed} onClick={onDownload}>Tải CSV</button>
  </div>
 </div>;
}

function EndSessionForm({session,loadHistory,readEvidence}:{session:LessonSession;loadHistory:EndSessionHistoryLoader;readEvidence:EndSessionReportProps['readEvidence']}){
 const [evidence,setEvidence]=useState<Record<AttendanceEvidenceSource,EvidenceState>>({van_tay:{text:''},zoom:{text:''}});
 const [sourcesConfirmed,setSourcesConfirmed]=useState(false);
 const [draft,setDraft]=useState<EndSessionDraft>();
 const [confirmed,setConfirmed]=useState(false);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [status,setStatus]=useState('');
 const [copyFallback,setCopyFallback]=useState('');
 const sourceJobs=useRef<Partial<Record<AttendanceEvidenceSource,AbortController>>>({});
 const reportJob=useRef<AbortController|undefined>(undefined);
 const live=useRef(true);
 useEffect(()=>{
  live.current=true;
  return ()=>{
   live.current=false;
   Object.values(sourceJobs.current).forEach(controller=>controller.abort());
   reportJob.current?.abort();
  };
 },[]);

 function invalidate(){
  reportJob.current?.abort();
  setLoading(false);
  setDraft(undefined);
  setConfirmed(false);
  setError('');
  setStatus('');
  setCopyFallback('');
 }
 function updateEvidence(source:AttendanceEvidenceSource,value:EvidenceState){
  setEvidence(previous=>({...previous,[source]:value}));
 }
 async function pick(source:AttendanceEvidenceSource,file:File){
  invalidate();
  setSourcesConfirmed(false);
  sourceJobs.current[source]?.abort();
  const job=new AbortController();
  sourceJobs.current[source]=job;
  updateEvidence(source,{fileName:file.name,loading:true,text:''});
  try{
   const text=await readEvidence(file,source,job.signal);
   if(job.signal.aborted||!live.current)return;
   if(text.length>150_000)throw Error('Tệp có quá nhiều dòng. Chọn phần dữ liệu thuộc ca học.');
   updateEvidence(source,{fileName:file.name,text,error:text.trim()?'':'Chưa nhận diện được chữ. Chọn lại tệp rõ hơn hoặc chép nội dung đã kiểm từ tệp.'});
  }catch(err){
   if(job.signal.aborted||!live.current)return;
   updateEvidence(source,{fileName:file.name,text:'',error:err instanceof Error?err.message:'Chưa đọc được tệp điểm danh.'});
  }
 }
 function edit(source:AttendanceEvidenceSource,text:string){
  invalidate();
  setSourcesConfirmed(false);
  updateEvidence(source,{...evidence[source],text,error:undefined});
 }
 const ready=sourcesConfirmed&&Object.values(evidence).every(value=>value.fileName&&value.text.trim()&&value.text.length<=150_000&&!value.loading&&!value.error);
 async function generate(){
  if(!ready)return;
  invalidate();
  const job=new AbortController();
  reportJob.current=job;
  setLoading(true);
  try{
   const payload=await prepareEndSessionReport(loadHistory,session,evidence.van_tay.text,evidence.zoom.text,job.signal);
   if(job.signal.aborted||!live.current)return;
   setDraft(payload);
   setStatus('Đã lập bảng. Kiểm tra dòng cần đối soát trước khi sao chép hoặc tải.');
  }catch(err){
   if(!job.signal.aborted&&live.current)setError(err instanceof Error?err.message:'Chưa tạo được báo cáo của ca.');
  }finally{
   if(!job.signal.aborted&&live.current)setLoading(false);
  }
 }
 async function copy(){
  if(!draft||!confirmed)return;
  const text=classReportText(draft);
  const job=reportJob.current;
  setCopyFallback('');
  try{
   await navigator.clipboard.writeText(text);
   if(!job?.signal.aborted&&live.current)setStatus(`Đã sao chép bảng tổng hợp lớp ${draft.session.class_name}.`);
  }catch{
   if(job?.signal.aborted||!live.current)return;
   setCopyFallback(text);
   setStatus('Có thể chọn và sao chép nội dung bên dưới.');
  }
 }
 function download(){
  if(!draft||!confirmed)return;
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([endSessionCsv(draft)],{type:'text/csv;charset=utf-8'}));
  link.href=url;
  const className=draft.session.class_name.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1F]+/g,'-').replace(/\s+/g,'-');
  link.download=`MTM-bao-cao-${className}-${session.lesson_date}-${session.start_time.replace(':','')}.csv`;
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1_000);
 }
 return <>
  <div className="es-evidence-grid">
   {(['van_tay','zoom'] as const).map(source=><EvidenceInput key={source} source={source} value={evidence[source]} onPick={file=>void pick(source,file)} onEdit={text=>edit(source,text)}/>)}
  </div>
  <label className="es-check">
   <input type="checkbox" checked={sourcesConfirmed} onChange={event=>{invalidate();setSourcesConfirmed(event.currentTarget.checked);}}/>
   <span>Tôi xác nhận hai tệp thuộc đúng lớp và ca học đã chọn.</span>
  </label>
  <button className="es-primary" type="button" disabled={!ready||loading} onClick={()=>void generate()}>{loading?'Đang đối chiếu bảng điểm…':'Lập báo cáo cuối ca'}</button>
  {error&&<p role="alert" className="es-warning">{error}</p>}
  {status&&<p role="status" className="es-status">{status}</p>}
  {draft&&<DraftTable draft={draft} confirmed={confirmed} setConfirmed={checked=>{setConfirmed(checked);setCopyFallback('');}} onCopy={()=>void copy()} onDownload={download}/>}
  {confirmed&&copyFallback&&<textarea className="es-copy" readOnly aria-label="Bảng lớp để sao chép" rows={7} value={copyFallback} onFocus={event=>event.currentTarget.select()}/>}
 </>;
}

function EndSessionWorkspace({sessions,loadHistory,readEvidence}:Omit<EndSessionReportProps,'owner'>){
 const [selection,setSelection]=useState('');
 const finished=finishedEndSessions(sessions);
 const session=finished.find(candidate=>endSessionKey(candidate)===selection);
 return <section className="es-root">
  <h2>Báo cáo cuối ca theo lớp</h2>
  <p>Chọn ca đã kết thúc, đưa bảng chấm công và ảnh Zoom vào để lập bảng tổng hợp gửi nhóm lớp.</p>
  <label className="es-session">
   <strong>Ca học</strong>
   <select value={session?selection:''} onChange={event=>setSelection(event.currentTarget.value)} disabled={!finished.length}>
    <option value="">{finished.length?'Chọn lớp và ca học':'Chưa có ca đã kết thúc trong lịch hiện tại'}</option>
    {finished.map(item=><option key={endSessionKey(item)} value={endSessionKey(item)}>{item.class_name} · {historyDate(item.lesson_date)} · {item.start_time}–{item.end_time}</option>)}
   </select>
  </label>
  {session&&<EndSessionForm key={endSessionKey(session)} session={session} loadHistory={loadHistory} readEvidence={readEvidence}/>}
 </section>;
}

export function EndSessionReport({owner,...props}:EndSessionReportProps){
 return <EndSessionWorkspace key={owner} {...props}/>;
}
