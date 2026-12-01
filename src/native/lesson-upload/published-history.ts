const DAY_MS=86_400_000;

function calendarDay(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:NaN;
}

export function isCalendarDay(value:unknown):value is string{
  return typeof value==='string'&&Number.isFinite(calendarDay(value));
}

export function lastHistoricalDay(weekStart:string){
  const start=calendarDay(weekStart);
  return Number.isFinite(start)?new Date(start-DAY_MS).toISOString().slice(0,10):'';
}

export function isHistoricalDay(day:string,weekStart:string){
  return calendarDay(day)<calendarDay(weekStart);
}

export type PublishedHistoryEntry={
  lessonCode:string;
  classId:string;
  className:string;
  startTime:string|null;
  title:string;
  kind:'homework'|'exam';
  hasSecondPaper:boolean;
};

export function readPublishedHistory(value:unknown,day:string):PublishedHistoryEntry[]|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {day:replyDay,entries}=value as {day?:unknown;entries?:unknown};
  if(replyDay!==day||!Array.isArray(entries))return null;
  const result:PublishedHistoryEntry[]=[],seen=new Set<string>();
  for(const entry of entries){
    if(!entry||typeof entry!=='object'||Array.isArray(entry))return null;
    const {lessonCode,classId,className,startTime,title,kind,hasSecondPaper}=entry as Partial<PublishedHistoryEntry>;
    if(typeof lessonCode!=='string'||!/^[a-z0-9][a-z0-9-]{0,159}$/.test(lessonCode)
      ||typeof classId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(classId)
      ||typeof className!=='string'||!className.trim()||typeof title!=='string'||!title.trim()
      ||!(startTime===null||(typeof startTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)))
      ||(kind!=='homework'&&kind!=='exam')||typeof hasSecondPaper!=='boolean'||(kind==='exam'&&hasSecondPaper))return null;
    const key=classId+'|'+lessonCode;
    if(seen.has(key))return null;
    seen.add(key);
    result.push({lessonCode,classId,className,startTime,title,kind,hasSecondPaper});
  }
  return result;
}
