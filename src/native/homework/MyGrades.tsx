import {useEffect,useRef,useState} from 'react';
import type {GradeReport,GradeHomework} from './grades-contract';
import './my-grades.css';
const fmt=(n:number|null)=>n===null?'–':n.toLocaleString('vi-VN',{maximumFractionDigits:2});
const day=(at:number|null)=>at===null?'Chưa chốt':new Date(at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const week=(iso:string)=>{const d=new Date(iso.slice(0,10)+'T12:00:00+07:00');d.setDate(d.getDate()-((d.getDay()+6)%7));return d.toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});};
export default function MyGrades({report,parent=false,childId,onSelect}:{report?:GradeReport;parent?:boolean;childId?:string;onSelect?:(code:string)=>void}){
 const [data,setData]=useState<GradeReport|null>(report??null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[picked,setPicked]=useState<string|null>(null);
 useEffect(()=>{if(report){setData(report);setPicked(null);return;}let live=true;setData(null);setError('');setPicked(null);
  fetch('/api/btvn',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(parent?{ph:'grades',childId}:{action:'grades'}),signal:AbortSignal.timeout(30000)})
   .then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.message??'Chưa tải được điểm. Vui lòng thử lại.');if(!Array.isArray(d?.homework)||!Array.isArray(d?.monthly))throw Error('Chưa tải được điểm. Vui lòng thử lại.');if(live)setData(d);})
   .catch(e=>{if(live)setError(e.message);});return()=>{live=false;};
 },[report,parent,childId,retry]);
 const groups=new Map<string,GradeHomework[]>();for(const h of data?.homework??[]){const k=week(h.date),g=groups.get(k)??[];g.push(h);groups.set(k,g);}
 const selected=data?.homework.find(h=>h.lessonCode===picked);
 const detail=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(picked)detail.current?.scrollIntoView?.({behavior:'smooth',block:'start'});},[picked]);
 // Bấm tên bài chưa làm thì mở bài luôn; bài đã làm thì mở chi tiết ngay dưới tầm nhìn (trước đây khung chi tiết nằm cuối danh sách, HS tưởng bấm không ăn).
 const pick=(h:GradeHomework)=>{if(onSelect&&!h.attempts.length){onSelect(h.lessonCode);return;}setPicked(h.lessonCode);};
 return <section className="mtm-my-grades" aria-label={parent?'Điểm của con':'Điểm của em'}><h2>{parent?'Điểm của con':'Điểm của em'}</h2>
  <p>Điểm BTVN lấy lượt cao nhất từ khi giao bài đến hiện tại. {parent?'Con':'Em'} có thể làm lại để cải thiện.</p>
  {!data&&!error&&<p role="status">Đang tải điểm…</p>}{error&&<p role="alert">{error} <button onClick={()=>setRetry(v=>v+1)}>Thử lại</button></p>}
  {data&&<><h3>Bài tập về nhà theo tuần</h3>{!groups.size&&<p>Chưa có bài được giao.</p>}
   {[...groups].map(([w,rows])=><div key={w}><h4>Tuần từ {w}</h4><div className="mtm-grades-scroll"><table><thead><tr><th>Bài</th><th>Ngày giao</th><th>Hạn</th><th>Điểm tốt nhất</th><th>Kết quả</th></tr></thead><tbody>{rows.map(h=><tr key={h.lessonCode}><td data-label="Bài"><button onClick={()=>pick(h)}>{h.title}</button></td><td data-label="Ngày giao">{day(h.assignedAt)}</td><td data-label="Hạn">{day(h.dueAt)}</td><td data-label="Điểm tốt nhất">{fmt(h.bestScore)}</td><td data-label="Kết quả" className={h.bestScore===null?'':h.bestScore>=7?'mtm-grade-pass':'mtm-grade-retry'}>{h.status}</td></tr>)}</tbody></table></div></div>)}
   {selected&&<div ref={detail} className="mtm-grade-detail" aria-live="polite"><h3>{selected.title}</h3><button onClick={()=>setPicked(null)}>Đóng chi tiết</button>
    {!selected.attempts.length&&<p>Chưa làm. Em mở bài để bắt đầu.</p>}{selected.attempts.map((a,i)=><div key={a.number+'-'+i}><h4>Lượt {a.number}: {a.score===null?'Đang chấm':fmt(a.score)+'/10'}</h4><p>{day(a.submittedAt)}</p>
     {a.questions.length?<ul>{a.questions.map(q=><li key={q.number}>{q.part} · Câu {q.number}: {q.earned===null?'Đang chấm':fmt(q.earned)+'/'+fmt(q.maximum)+(q.maximum!==null&&q.earned<q.maximum?' · Cần làm lại':'')}</li>)}</ul>:<p>Chưa có điểm từng câu cho lượt này.</p>}</div>)}
    {onSelect?<button className="mtm-grade-action" onClick={()=>onSelect(selected.lessonCode)}>{selected.attempts.length?'Làm lại':'Làm bài'}</button>:<a className="mtm-grade-action" href={'/btvn/cua-em/'+encodeURIComponent(selected.lessonCode)}>Mở bài để làm lại</a>}
   </div>}
   <h3>Thi kết thúc tháng</h3><div className="mtm-grades-scroll"><table><thead><tr><th>Tháng</th><th>Mã đề</th><th>Điểm</th></tr></thead><tbody>{data.monthly.map(m=><tr key={m.month+'-'+m.paper}><td data-label="Tháng">{m.month.slice(5)+'/'+m.month.slice(0,4)}</td><td data-label="Mã đề">Mã đề {m.paper}</td><td data-label="Điểm">{m.score===null?'Đang chấm':fmt(m.score)+'/10'}</td></tr>)}</tbody></table></div>{!data.monthly.length&&<p>Chưa có kỳ thi tháng.</p>}
  </>}
 </section>;
}
