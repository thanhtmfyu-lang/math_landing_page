import {latestForSession,listSessionAssessments,sessionKey,workKind,type LessonUpload,type UploadDashboard} from './model';
import {uploadProgress} from './upload-progress';

const DAY_MS=86_400_000;

function calendarDay(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:NaN;
}

export function lastHistoricalDay(weekStart:string){
  const start=calendarDay(weekStart);
  return Number.isFinite(start)?new Date(start-DAY_MS).toISOString().slice(0,10):'';
}

export function publishedHistoryRequest(day:string,weekStart:string){
  if(!(calendarDay(day)<calendarDay(weekStart)))return null;
  return {action:'dashboard',from:day,to:day};
}

export function publishedHistoryForDay(data:UploadDashboard,day:string){
  const sessions=[...new Map(data.sessions.filter(session=>session.lesson_date===day)
    .map(session=>[sessionKey(session),session])).values()];
  sessions.sort((a,b)=>a.start_time.localeCompare(b.start_time)||a.class_name.localeCompare(b.class_name,'vi'));
  return sessions.flatMap(session=>{
    const homework=latestForSession(data.uploads,session);
    const assignments=[homework,...listSessionAssessments(data.uploads,session)];
    return assignments.filter((upload):upload is LessonUpload=>!!upload&&uploadProgress(upload).published)
      .map(upload=>({
        id:upload.id,classId:session.class_id,className:session.class_name,startTime:session.start_time.slice(0,5),
        title:upload.title,version:upload.version,kind:workKind(upload),hasSecondPaper:upload.homework2_uploaded===true,
      }));
  });
}

export type PublishedHistoryEntry=ReturnType<typeof publishedHistoryForDay>[number];
