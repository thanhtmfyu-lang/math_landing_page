import {lazy,Suspense,useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {loadPublishedLessonHistory} from './backend';
import {lastHistoricalDay,type PublishedHistoryEntry} from './published-history';

const PublishedLessonPreview=lazy(()=>import('./PublishedLessonPreview'));

type SearchState={loading:true}|{day:string;entries:PublishedHistoryEntry[]}|{error:string};

export default function PublishedLessonHistory({owner,weekStart}:{owner:string;weekStart:string}){
  const [day,setDay]=useState('');
  const [result,setResult]=useState<SearchState|null>(null);
  const [preview,setPreview]=useState<{entry:PublishedHistoryEntry;day:string}|null>(null);
  const request=useRef<AbortController|null>(null);
  const closePreview=useCallback(()=>setPreview(null),[]);
  const lastDay=lastHistoricalDay(weekStart);
  const busy=result!==null&&'loading' in result;
  useEffect(()=>()=>request.current?.abort(),[]);

  async function search(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(request.current)return;
    const controller=new AbortController();
    request.current=controller;
    setPreview(null);
    setResult({loading:true});
    const timer=setTimeout(()=>{
      if(request.current!==controller||controller.signal.aborted)return;
      request.current=null;
      controller.abort();
      setResult({error:'Tra cứu quá thời gian chờ. Bấm Tra cứu để thử lại.'});
    },15_000);
    try{
      const entries=await loadPublishedLessonHistory(owner,day,weekStart,controller.signal);
      if(!controller.signal.aborted)setResult({day,entries});
    }catch(error){
      if(!controller.signal.aborted)setResult({error:error instanceof Error?error.message:'Chưa tra cứu được bài đã đăng.'});
    }finally{
      clearTimeout(timer);
      if(request.current===controller)request.current=null;
    }
  }

  return <details className="lu-panel lu-week-overview">
    <summary>Bài đã đăng các tuần trước</summary>
    <form onSubmit={event=>void search(event)}>
      <label>Ngày học
        <input type="date" required value={day} max={lastDay} disabled={busy}
          onChange={event=>{setDay(event.target.value);setResult(null);}}/>
      </label>
      <button type="submit" disabled={!day||!lastDay||busy}>{busy?'Đang tra cứu…':'Tra cứu'}</button>
    </form>
    {result&&'error' in result&&<p role="alert">{result.error}</p>}
    {result&&'entries' in result&&(result.entries.length===0
      ?<p role="status">Không có bài đã đăng trong lịch học của ngày này.</p>
      :<div className="lu-table-scroll"><table>
        <thead><tr><th scope="col">Lớp · Giờ học</th><th scope="col">Bài đã đăng</th><th scope="col">Xem bài</th></tr></thead>
        <tbody>{result.entries.map(entry=><tr key={`${entry.classId}|${entry.lessonCode}`}>
          <th scope="row">{entry.className}{entry.startTime&&<small>{entry.startTime}</small>}</th>
          <td><b>{entry.title}</b><small>{entry.kind==='exam'?'Đề kiểm tra':'BTVN'}</small></td>
          <td><button type="button" className="lu-preview-action" aria-haspopup="dialog"
            aria-label={`Kiểm tra bài đã đăng · ${entry.className} · ${entry.title}`}
            onClick={()=>setPreview({entry,day:result.day})}>Kiểm tra bài đã đăng</button></td>
        </tr>)}</tbody>
      </table></div>)}
    {preview&&<Suspense fallback={<p role="status">Đang mở bài đã đăng…</p>}>
      <PublishedLessonPreview key={`${preview.day}|${preview.entry.classId}|${preview.entry.lessonCode}`} owner={owner}
        target={{day:preview.day,lessonCode:preview.entry.lessonCode,classId:preview.entry.classId}}
        className={preview.entry.className} title={preview.entry.title}
        hasSecondPaper={preview.entry.hasSecondPaper} onClose={closePreview}/>
    </Suspense>}
  </details>;
}
