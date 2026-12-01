import type {PracticeExam} from '../exams/data';
import {isCalendarDay} from './published-history';

export type PublishedLessonPreviewRequest = {
  uploadId:string;
  classId:string;
  paper:1|2;
  isTest:boolean;
};

export type PublishedHistoryPreviewRequest = {
  day:string;
  lessonCode:string;
  classId:string;
  paper:1|2;
};

export type PublishedPreviewRequest=PublishedLessonPreviewRequest|PublishedHistoryPreviewRequest;

type PublishedPreviewContent = {
  classId:string;
  className:string;
  kind:'homework'|'exam';
  paper:1|2;
  lessonCode:string;
  sourceVersion:string;
  title:string;
  exam:PracticeExam;
};

export type PublishedLessonPreviewData = PublishedPreviewContent & {uploadId:string};
export type PublishedHistoryPreviewData = PublishedPreviewContent & {day:string};
export type PublishedPreviewData = PublishedLessonPreviewData|PublishedHistoryPreviewData;

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const code=/^[a-z0-9][a-z0-9-]{0,159}$/;

export function parsePublishedLessonPreviewRequest(value:unknown):PublishedLessonPreviewRequest|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {uploadId,classId,paper,isTest}=value as Record<string,unknown>;
  if(typeof uploadId!=='string'||!uuid.test(uploadId)||typeof classId!=='string'||!uuid.test(classId)
    ||(paper!==1&&paper!==2)||typeof isTest!=='boolean')return null;
  return {uploadId,classId,paper,isTest};
}

export function parsePublishedHistoryPreviewRequest(value:unknown):PublishedHistoryPreviewRequest|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {day,lessonCode,classId,paper}=value as Record<string,unknown>;
  if(!isCalendarDay(day)||typeof lessonCode!=='string'||!code.test(lessonCode)
    ||typeof classId!=='string'||!uuid.test(classId)||(paper!==1&&paper!==2))return null;
  return {day,lessonCode,classId,paper};
}

export function readPublishedLessonPreview(value:unknown,request:PublishedLessonPreviewRequest):PublishedLessonPreviewData|null;
export function readPublishedLessonPreview(value:unknown,request:PublishedHistoryPreviewRequest):PublishedHistoryPreviewData|null;
export function readPublishedLessonPreview(value:unknown,request:PublishedPreviewRequest):PublishedPreviewData|null;
export function readPublishedLessonPreview(value:unknown,request:PublishedPreviewRequest):PublishedPreviewData|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {uploadId,day,classId,className,kind,paper,lessonCode,sourceVersion,title,exam}=value as
    Partial<PublishedPreviewContent & {uploadId:string;day:string}>;
  if(classId!==request.classId||paper!==request.paper)return null;
  if((kind!=='exam'&&kind!=='homework')||(kind==='exam'&&paper!==1))return null;
  if(typeof className!=='string'||!className.trim()||typeof title!=='string'||!title.trim())return null;
  if(typeof lessonCode!=='string'||!code.test(lessonCode)
    ||typeof sourceVersion!=='string'||!/^[a-f0-9]{64}$/.test(sourceVersion))return null;
  if(!exam||typeof exam!=='object'||!Array.isArray(exam.questions)||exam.questions.length===0
    ||exam.questions.some(q=>!q||typeof q.id!=='string'||!['mc','tf','short','self'].includes(q.kind)))return null;
  const content:PublishedPreviewContent={classId,className,kind,paper,lessonCode,sourceVersion,title,exam};
  if('day' in request)return day===request.day&&lessonCode===request.lessonCode?{...content,day}:null;
  return uploadId===request.uploadId?{...content,uploadId}:null;
}
